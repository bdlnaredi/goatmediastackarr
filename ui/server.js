// GoatMediaStackarr: a self-hosted dashboard for your media apps.
// Copyright (C) 2026 bdlnaredi
// This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License
// as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.
// This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details: see the LICENSE file.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const DATA = process.env.DATA_DIR || '/data', FILE = path.join(DATA, 'db.json');

fs.mkdirSync(DATA, { recursive: true });
const tclients = require('./lib/torrentclients');
const totp = require('./lib/totp'), channels = require('./lib/channels'), AL = require('./lib/alerts'), LP = require('./lib/langpref'), BOTS = require('./lib/bots'), CLOUD = require('./lib/cloud'), listsLib = require('./lib/lists');
CLOUD.setConfDir(DATA);
const PORT = +process.env.PORT || 5080, DEMO = /^(1|true|yes|on)$/i.test(String(process.env.DEMO || '').trim()), DAY = 864e5;
// A day as 2026-11-01, in the server's own time zone.
const dayKey = (t = Date.now()) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const demo = DEMO ? require('./lib/demo').create({ streams: 2 }) : null;
// Inside the container the release number comes from the image (GOAT_VERSION); otherwise from package.json.
const VERSION = (() => { const g = String(process.env.GOAT_VERSION || '').replace(/^v/, ''); if (g && g !== 'dev') return g; try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'))).version; } catch { return 'dev'; } })();
const TRUST = /^(1|true|yes)$/i.test(process.env.TRUST_PROXY || ''), SETUP_TOKEN = process.env.SETUP_TOKEN || '';
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const PUB = path.join(__dirname, 'public'), KEYF = path.join(DATA, 'secret.key');
let KEY; try { KEY = fs.readFileSync(KEYF); } catch { KEY = crypto.randomBytes(32); fs.writeFileSync(KEYF, KEY, { mode: 0o600 }); }
const enc = v => {
  if (!v) return v;
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv), ct = Buffer.concat([c.update(String(v), 'utf8'), c.final()]);
  return 'enc:' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
};
const dec = v => {
  if (!v || !String(v).startsWith('enc:')) return v;
  try {
    const b = Buffer.from(v.slice(4), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch { return ''; }
};
let db = { users: [], services: [], requests: [], alerts: null };
if (fs.existsSync(FILE)) {
  try { db = JSON.parse(fs.readFileSync(FILE)); }
  catch (e) {
    try { db = JSON.parse(fs.readFileSync(FILE + '.bak')); console.error('db.json could not be read, so the last automatic copy (db.json.bak) was loaded instead.'); }
    catch { console.error('db.json is damaged and there is no usable db.json.bak. Refusing to start so nothing is overwritten. Restore it from a backup in ' + DATA); process.exit(1); }
  }
}
const defaults = d => {
  d.users = d.users || []; d.services = d.services || []; d.requests = d.requests || []; d.log = d.log || []; d.history = d.history || [];
  d.seedRules = d.seedRules || []; d.reports = (Array.isArray(d.reports) ? d.reports : []).filter(x => x && typeof x === 'object' && x.id); d.monthReports = d.monthReports && typeof d.monthReports === 'object' && !Array.isArray(d.monthReports) ? d.monthReports : {}; d.statusLinks = []; /* status pages were removed, so old addresses stop working */ d.invites = d.invites || []; d.settings = d.settings || {}; d.sites = d.sites || [];
  return d;
};
// Turns the on-disk form (secrets encrypted) into the in-memory form, and upgrades the old single alert channel.
const decryptAll = d => {
  d.services.forEach(s => { s.apiKey = dec(s.apiKey); s.pass = dec(s.pass); });
  if (d.alerts) {
    if (!d.alerts.channels) {
      const a = d.alerts;
      d.alerts.channels = (a.target || (a.type === 'telegram' && a.token)) ? [{ id: crypto.randomBytes(6).toString('hex'), type: a.type || 'ntfy', target: a.target || '', token: dec(a.token) || '', chat: a.chat || '' }] : [];
    } else d.alerts.channels.forEach(c => { c.token = dec(c.token); c.pass = dec(c.pass); });
    delete d.alerts.type; delete d.alerts.target; delete d.alerts.token; delete d.alerts.chat;
  }
  d.users.forEach(u => { if (u.totp && u.totp.secret) u.totp.secret = dec(u.totp.secret); });
  (d.sites || []).forEach(x => { if (typeof x.jar === 'string') { try { x.jar = JSON.parse(dec(x.jar) || '{}'); } catch { x.jar = {}; } } x.jar = x.jar || {}; });
  return d;
};
const dehydrate = d => JSON.stringify({ ...d,
  services: d.services.map(s => ({ ...s, apiKey: enc(s.apiKey), pass: enc(s.pass) })),
  alerts: d.alerts && { ...d.alerts, channels: (d.alerts.channels || []).map(c => ({ ...c, token: enc(c.token), pass: enc(c.pass) })) },
  users: d.users.map(u => u.totp ? { ...u, totp: { ...u.totp, secret: enc(u.totp.secret) } } : u),
  sites: (d.sites || []).map(x => ({ ...x, jar: enc(JSON.stringify(x.jar || {})) })) }, null, 1);
db = decryptAll(defaults(db));
let lastBak = 0, saveFail = null;
// A save that cannot be written (the disk is full, or read-only) never stops the dashboard: it keeps running from
// memory, says so in the log and on the Health page, and saves again once there is room.
const saveErr = e => {
  const first = !saveFail || Date.now() - saveFail.logged > 6e4;
  saveFail = { code: e.code || e.message, at: Date.now(), logged: first ? Date.now() : saveFail.logged };
  if (first) console.error(`[goat] Could not save the settings to ${DATA} (${e.code || e.message}).${e.code === 'ENOSPC' ? ' The disk is full: free some space there.' : ''} The dashboard keeps running; changes are saved once it can write again.`);
};
const save = () => {
  if (DEMO) return;
  const tmp = FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, dehydrate(db), { mode: 0o600 });
    try { if (fs.existsSync(FILE) && Date.now() - lastBak > 36e5) { fs.copyFileSync(FILE, FILE + '.bak'); lastBak = Date.now(); } } catch {}
    fs.renameSync(tmp, FILE);
    saveFail = null;
  } catch (e) { try { fs.unlinkSync(tmp); } catch {} saveErr(e); }
};
if (DEMO) {
  // Demo: everything lives in memory, points at built-in pretend apps, and nothing is written to the data folder.
  const base = 'http://127.0.0.1:' + PORT + '/__demo/', mk = (n, k) => ({ id: crypto.randomBytes(6).toString('hex'), type: k, name: n, url: base + k, apiKey: 'demo', user: 'demo', pass: 'demo' });
  const salt = a => crypto.randomBytes(6).toString('hex'), mkU = (name, pw, role, extra = {}) => { const sl = salt(); return { id: crypto.randomBytes(6).toString('hex'), name, role, salt: sl, hash: crypto.scryptSync(pw, sl, 32).toString('hex'), access: [], ...extra }; };
  db = defaults({ users: [mkU('demo', 'demo-mediahub', 'admin'), mkU('guest', 'guest-mediahub', 'user')], alerts: { channels: [], reports: true }, requests: [],
    services: [['Sonarr', 'sonarr'], ['Radarr', 'radarr'], ['qBittorrent', 'qbittorrent'], ['Plex', 'plex'], ['Jellyfin', 'jellyfin'], ['Seerr', 'seerr'], ['Jackett', 'jackett'], ['Prowlarr', 'prowlarr'], ['Lidarr', 'lidarr'], ['Readarr', 'readarr'], ['Bazarr', 'bazarr'], ['SABnzbd', 'sabnzbd'], ['Tautulli', 'tautulli'], ['Unraid', 'unraid']].map(x => mk(x[0], x[1])) });
  db.users[1].access = db.services.map(x => x.id);
  db.settings.plexLogin = { on: true, sid: db.services.find(x => x.type === 'plex').id, auto: true };
  db.settings.lists = { trakt: { id: 'demo' }, tmdb: { key: 'demo' }, tvdb: { key: 'demo' } };
  db.requests.push({ id: 'r1', sid: db.services.find(x => x.type === 'seerr').id, uid: db.users[1].id, user: 'guest', mediaType: 'movie', mediaId: 801, title: 'Hidden Harbor', year: '2024', poster: '', status: 'pending', at: Date.now() - 3600e3 * 5 });
  // Family voting and the storage page have something to show: two more people, their requests, and two weeks of disk samples.
  // Switch profile has someone to switch to: Asha and Ravi have PINs, and Chhotu is a kids profile.
  const pinOf = p => { const sl = salt(); return { salt: sl, hash: crypto.scryptSync(p, sl, 32).toString('hex') }; };
  db.users.push(mkU('asha', 'asha-mediahub', 'user', { pin: pinOf('1234') }), mkU('ravi', 'ravi-mediahub', 'user', { pin: pinOf('1234') }), mkU('chhotu', 'chhotu-mediahub', 'user', { kids: { age: 7 } }));
  const sk = db.services.find(x => x.type === 'seerr').id, [, gu, as, rv] = db.users;
  db.requests.push({ id: 'r2', sid: sk, uid: as.id, user: 'asha', mediaType: 'movie', mediaId: 802, title: 'Paper Lanterns', year: '2025', poster: '', status: 'pending', at: Date.now() - 3600e3 * 30, votes: [rv.id] },
    { id: 'r3', sid: sk, uid: rv.id, user: 'ravi', mediaType: 'tv', mediaId: 803, title: 'The Long Orbit', year: '2026', poster: '', status: 'approved', stage: 'downloading', progress: 0.42, at: Date.now() - 3600e3 * 50, votes: [as.id, gu.id] },
    { id: 'r4', sid: sk, uid: as.id, user: 'asha', mediaType: 'movie', mediaId: 804, title: 'Saltwater Kids', year: '2024', poster: '', status: 'pending', at: Date.now() - 3600e3 * 4 },
    { id: 'r5', sid: sk, uid: rv.id, user: 'ravi', mediaType: 'movie', mediaId: 5001, title: 'Glass Meridian', year: '2024', poster: '', status: 'approved', stage: 'available', toldReady: 1, at: Date.now() - 864e5 * 20 },
    { id: 'r6', sid: sk, uid: as.id, user: 'asha', mediaType: 'movie', mediaId: 5002, title: 'Salt & Ember', year: '2023', poster: '', status: 'approved', stage: 'available', toldReady: 1, at: Date.now() - 864e5 * 12 },
    { id: 'r7', sid: sk, uid: as.id, user: 'asha', mediaType: 'movie', mediaId: 5005, title: 'Orbit Breakers', year: '2021', poster: '', status: 'approved', stage: 'available', toldReady: 1, at: Date.now() - 864e5 * 9 });
  const T = 8e12, now0 = Date.now();
  // Leaving soon: two titles on the list; the guest has a request limit.
  db.settings.leaving = { on: true, days: 90, unwatchedDays: 0, freePct: 0, warn: 7, movies: true, shows: true };
  db.leaving = [{ key: 'movie:5003', sid: db.services.find(x => x.type === 'radarr').id, id: 3, tv: false, title: 'Copper Valley', year: 2021, poster: require('./lib/demo').svg('Copper Valley', 160, 3), size: 9e9, why: 'watched 124 days ago', since: Date.now() - 2 * 864e5, at: Date.now() + 5 * 864e5 },
    { key: 'movie:5004', sid: db.services.find(x => x.type === 'radarr').id, id: 4, tv: false, title: 'North of Nowhere', year: 2019, poster: require('./lib/demo').svg('North of Nowhere', 280, 4), size: 7e9, why: 'watched 201 days ago', since: Date.now() - 864e5, at: Date.now() + 6 * 864e5 }];
  db.leavingT = Date.now(); db.users[1].reqLimit = { n: 0, movies: 3, tv: 2, days: 7 };
  // Ratio keeper: three trackers in different health.
  const G = 1024 ** 3;
  db.settings.ratio = { on: true, prowlarr: false, keep: true, trackers: { 'iptorrents.example': { name: 'IPTorrents', indexerId: 1, min: 1, baseUp: 820 * G, baseDown: 410 * G, baseAt: Date.now() - 864e5 * 20 },
    'torrentleech.example': { name: 'TorrentLeech', indexerId: 2, min: 1, baseUp: 260 * G, baseDown: 238 * G, baseAt: Date.now() - 864e5 * 9 }, 'torrentday.example': { name: 'TorrentDay', indexerId: 3, min: 0.7 } } };
  db.ratioCounts = { trk: { 'iptorrents.example': { up: 64 * G, down: 31 * G }, 'torrentleech.example': { up: 3 * G, down: 12 * G }, 'torrentday.example': { up: 140 * G, down: 92 * G } }, seen: {} };
  db.diskHist = { [`/media|${T}`]: { path: '/media', total: T, name: 'Media', pts: Array.from({ length: 15 * 24 }, (_, h) => [now0 - (15 * 24 - h) * 3600e3, Math.round(1.9e12 - h * 2.6e8 + Math.sin(h / 5) * 4e9)]) },
    [`/downloads|${2e12}`]: { path: '/downloads', total: 2e12, name: 'Downloads', pts: Array.from({ length: 15 * 24 }, (_, h) => [now0 - (15 * 24 - h) * 3600e3, Math.round(1.2e12 + Math.sin(h / 9) * 6e10)]) } };
}
if (db.users.length) save();
const uid = () => crypto.randomBytes(6).toString('hex');
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const audit = (who, action, detail) => { db.log.push({ at: Date.now(), user: who, action, detail: String(detail == null ? '' : detail).slice(0, 200) }); if (db.log.length > 500) db.log.splice(0, db.log.length - 500); save(); };
const histKeys = new Set(db.history.map(h => h.hash + ':' + Math.round(h.at / 1000))), health = {};
const userOf = id => db.users.find(u => u.id === id);
const devLabel = ua => { ua = ua || ''; const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser';
  const o = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : ''; return o ? b + ' on ' + o : b; };
async function pushTo(url, title, body) {
  if (!/^https?:\/\//i.test(url || '')) return false;
  const go = async (u, opt) => { const r = await fetch(u, { method: 'POST', signal: AbortSignal.timeout(8000), ...opt }); if (!r.ok) throw new Error('Notification service returned ' + r.status); };
  if (/discord(app)?\.com\/api\/webhooks/i.test(url)) await go(url, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: `**${title}**\n${body}` }) });
  else await go(url, { headers: { Title: title }, body });
  return true;
}
// ---------- What happened, for the phone app's notifications ----------
// One list for everyone: each entry is for one profile (its id) or for every admin ('@admins'). The app asks for what
// is new since the last one it saw, and shows the kinds the person turned on. [link] says which page a tap opens.
const FEED_KINDS = ['ready', 'reqstatus', 'request', 'report', 'download', 'problem', 'stream', 'update', 'test'];
// ref: what the item is about (a request's id), so a phone can act on it from the notification itself.
const feed = (to, kind, title, body, link = '', ref = '') => {
  if (!db.feed) db.feed = { n: 0, items: [] };
  const f = db.feed; f.n++; f.items.push({ id: f.n, at: Date.now(), to, kind, title: String(title).slice(0, 120), body: String(body || '').slice(0, 500), link: String(link).slice(0, 80), ...(ref ? { ref: String(ref).slice(0, 40) } : {}) });
  if (f.items.length > 600) f.items.splice(0, f.items.length - 600);
  save(); pushOut(f.items[f.items.length - 1]);
};
const notifyUser = (u, title, body, kind = 'reqstatus', link = '') => {
  if (u) feed(u.id, kind, title, body, link);
  // "Ready for you" emails: what arrived is collected and sent together a few minutes later, not one email each.
  if (u && kind === 'ready' && u.readyMail && u.email) { (readyQ[u.id] = readyQ[u.id] || []).push({ title, body, link, at: Date.now() }); }
  // A linked Telegram or Discord chat hears about its own requests too.
  if (u && u.chats && ['reqstatus', 'ready'].includes(kind) && globalThis.__bots) for (const [k, id] of Object.entries(u.chats)) globalThis.__bots.tell(k, id, `${title}: ${body}`).catch(() => {});
  return u && u.notify ? pushTo(u.notify, title, body) : Promise.resolve(false);
};
const readyQ = {}, READY_MS = Math.max(200, +process.env.READY_MAIL_MS || 600000);
async function readyFlush() {
  for (const [uid, items] of Object.entries(readyQ)) {
    const u = userOf(uid); delete readyQ[uid];
    if (!u || !u.email || !u.readyMail || !items.length) continue;
    const c = mailer(); if (!c) continue;
    const base = baseUrl(), F = 'font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif';
    const line = x => ({ text: x.body, href: base });
    const subject = items.length === 1 ? items[0].body.replace(/\.$/, '') : `${items.length} things are ready for you`;
    const text = `Hi ${u.name},\n\n${items.map(x => '- ' + x.body).join('\n')}\n\n${base ? 'Open GoatMediaStackarr: ' + base + '\n\n' : ''}To stop these emails, turn off "Email me when something is ready" under Account.`;
    const html = `<!doctype html><html><body style="margin:0;background:#e9ecf2"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 10px"><table role="presentation" width="520" style="max-width:520px;width:100%;background:#fff;border-radius:12px"><tr><td style="padding:24px">
<div style="${F};font-size:20px;font-weight:700;color:#111">Ready for you, ${hx(u.name)}</div><ul style="padding-left:18px">${items.map(x => { const l = line(x); return `<li style="${F};font-size:14px;color:#222;margin:6px 0">${l.href ? `<a href="${hx(l.href)}" style="color:#2952cc">${hx(l.text)}</a>` : hx(l.text)}</li>`; }).join('')}</ul>
<p style="${F};font-size:11px;color:#889;margin-top:20px">To stop these emails, turn off <i>Email me when something is ready</i> under Account.</p></td></tr></table></td></tr></table></body></html>`;
    try { await require('./lib/smtp').sendMail({ host: c.host, port: c.port, secure: c.secure, user: c.user, pass: c.pass, from: c.from, insecure: !!c.insecure, to: u.email, subject: cut(subject, 150), text, html }); }
    catch (e) { audit('system', 'Ready email not sent', u.name + ': ' + e.message); }
  }
}
setInterval(() => readyFlush().catch(() => {}), READY_MS).unref();
const KINDS = ['sonarr', 'radarr', 'prowlarr', 'jackett', 'qbittorrent', 'rutorrent', 'deluge', 'transmission', 'seerr', 'unraid', 'plex', 'jellyfin', 'emby', 'tautulli', 'sabnzbd', 'nzbget', 'bazarr', 'lidarr', 'readarr', 'audiobookshelf', 'wizarr'];
const SESSF = path.join(DATA, 'sessions.json'), th = t => crypto.createHash('sha256').update(String(t || '')).digest('hex');
let sessions; try { sessions = new Map(Object.entries(JSON.parse(fs.readFileSync(SESSF))).map(([k, v]) => [k, typeof v === 'string' ? { uid: v, at: 0, seen: 0, ua: '', ip: '' } : v])); } catch { sessions = new Map(); }
const saveSess = () => { if (DEMO) return; try { fs.writeFileSync(SESSF, JSON.stringify(Object.fromEntries(sessions)), { mode: 0o600 }); } catch (e) { saveErr(e); } };
const qbCookie = {}, fails = {};
const ipOf = req => TRUST ? String(req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress).trim() : String(req.socket.remoteAddress || '');

const mkUser = (name, pw, role) => { const salt = uid(); return { id: uid(), name, role, salt, hash: hash(pw, salt), access: [] }; };
// Trending / popular / anticipated lists. The keys are the admin's own, kept in settings; the sites can be moved with TRAKT_URL, TMDB_URL and TVDB_URL.
const listKeys = () => { const l = (db.settings || {}).lists || {}; return { trakt: String((l.trakt || {}).id || ''), tmdb: String((l.tmdb || {}).key || ''), tvdb: String((l.tvdb || {}).key || '') }; };
// Box office and film news (Cinema in the menu): the news sites' feeds, and TMDB for the films in cinemas.
const cinema = require('./lib/cinema').create({
  fetch: async url => {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (GoatMediaStackarr news reader)', Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const t = await r.text(); return t.length > 4e6 ? t.slice(0, 4e6) : t;
  },
  tmdb: (path, params) => listKeys().tmdb ? lists.raw(path, params) : Promise.resolve(null),
  log: m => console.error(m),
});
// The release tracker: films people asked to hear about, checked every 6 hours; once one streams in their country,
// they hear where (the bell, their phone, Telegram or Discord), and the films people asked for are requested then too.
// Stars you follow: a trailer, a release date or a first look in the news is sent to you once (checked every 30 minutes).
async function starTick() {
  if (DEMO) return;
  const fol = db.personFollows || []; if (!fol.length) return;
  const all = await cinema.allNews().catch(() => []), fresh = all.filter(x => x.at && Date.now() - x.at < 2 * 864e5 && cinema.BIG.test(x.title));
  if (!fresh.length) return;
  db.starTold = db.starTold || {}; let changed = false;
  for (const uid of new Set(fol.map(f => f.uid))) {
    const u = userOf(uid); if (!u || u.kids) continue;
    const people = fol.filter(f => f.uid === uid).map(f => f.name), told = new Set(db.starTold[uid] || []);
    for (const x of fresh) {
      const st = cinema.starsIn(x, people); if (!st.length || told.has(x.link)) continue;
      told.add(x.link); changed = true;
      notifyUser(u, st.join(', ') + ' in the news', x.title + ' (' + x.source + ')', 'stars', 'news').catch(() => {});
    }
    db.starTold[uid] = [...told].slice(-300);
  }
  if (changed) save();
}
setTimeout(() => { starTick().catch(() => {}); setInterval(() => starTick().catch(() => {}), 30 * 60e3).unref(); }, 90e3).unref();
async function ottTick() {
  if (DEMO || !listKeys().tmdb) return;
  const open = (db.ottWatch || []).filter(w => !w.done); if (!open.length) return;
  const seen = new Map();
  for (const w of open) {
    const k = w.tmdb + ':' + w.region;
    if (!seen.has(k)) seen.set(k, await cinema.film(w.tmdb, w.region).catch(() => null));
    const f = seen.get(k); if (!f || !f.ott || !f.ott.streaming.length) continue;
    w.done = Date.now(); w.where = f.ott.streaming.map(x => x.name).slice(0, 3);
    const u = userOf(w.uid);
    if (u) notifyUser(u, `${w.title || f.title} is streaming now`, `On ${w.where.join(', ')} in ${w.region === 'us' ? 'the US' : 'India'}.`, 'ott', 'box').catch(() => {});
  }
  // Done ones are kept for two weeks, then forgotten.
  db.ottWatch = (db.ottWatch || []).filter(w => !w.done || Date.now() - w.done < 14 * 864e5);
  save();
}
setTimeout(() => { ottTick().catch(() => {}); setInterval(() => ottTick().catch(() => {}), 6 * 3600e3).unref(); }, 120e3).unref();
// The sound language in every Radarr and Sonarr (lib/langpref.js): set up a few minutes after the start (also the
// first time, so the original language is the rule from the start), again every day for quality profiles added since,
// and whenever it is changed.
async function audioPrefApply() {
  const c = LP.clean({}, db.settings.audioPref || {}), results = [];
  for (const sv of db.services.filter(x => ['sonarr', 'radarr'].includes(x.type))) {
    try { const r = await LP.apply(sv.type, (pth, opt = {}) => ext(sv, pth, opt), c); results.push({ app: sv.name, ok: true, changes: r.done.length }); }
    catch (e) { results.push({ app: sv.name, ok: false, error: cut(e.message, 200) }); }
  }
  db.settings.audioPref = { ...c, applied: results.some(x => x.ok) ? { at: Date.now() } : c.applied, results }; save();
  return results;
}
if (!DEMO) setTimeout(() => { const t = () => audioPrefApply().catch(() => {}); t(); setInterval(t, 24 * 3600e3).unref(); }, +process.env.AUDIO_PREF_MS || 240e3).unref();
const lists = listsLib.create({ keys: listKeys, file: path.join(DATA, 'lists-cache.json'),
  urls: new Proxy({}, { get: (_, k) => String(process.env[k.toUpperCase() + '_URL'] || (DEMO ? `http://127.0.0.1:${PORT}/__demo/${k}` : { trakt: 'https://api.trakt.tv', tmdb: 'https://api.themoviedb.org/3', tvdb: 'https://api4.thetvdb.com/v4' }[k])).replace(/\/+$/, '') }),
  seerrPoster: async (kind, id) => { const s = db.services.find(x => x.type === 'seerr'); if (!s) return ''; const r = await fetch(`${s.url.replace(/\/+$/, '')}/api/v1/${kind === 'tv' ? 'tv' : 'movie'}/${id}`, { signal: AbortSignal.timeout(8000), headers: { 'X-Api-Key': s.apiKey } }); return r.ok ? ((await r.json()).posterPath || '') : ''; } });
// Two-step sign-in can be required: for everyone, for admins, or for chosen profiles. People who sign in with Plex
// are left out (Plex's own sign-in protects them), except admins.
const tfaPolicy = () => ['none', 'admins', 'everyone'].includes((db.settings || {}).require2fa) ? db.settings.require2fa : 'none';
const WA = require('./lib/webauthn'), pkTickets = new Map();
// The Android app's signing key (SHA-256), and any more from GOAT_ANDROID_CERTS (comma separated) for your own builds.
const APP_CERTS = ['82:2B:65:A5:94:0B:F5:E2:C2:7D:68:25:CC:42:E9:2D:73:63:52:7B:D8:2D:A0:97:BA:36:10:5B:81:90:D1:DE',
  ...String(process.env.GOAT_ANDROID_CERTS || '').split(',').map(x => x.trim().toUpperCase()).filter(x => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(x))];
const APP_HASHES = APP_CERTS.map(x => Buffer.from(x.replace(/:/g, ''), 'hex').toString('base64url'));
// The passkey's site: the address this page was opened at (no port), the way the browser sees it.
const rpOf = req => String((TRUST && req.headers['x-forwarded-host']) || req.headers.host || 'localhost').split(',')[0].trim().replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
const tfaRequired = u => !!u && (u.require2fa || tfaPolicy() === 'everyone' || (tfaPolicy() === 'admins' && u.role === 'admin')) && !(u.plex && u.role !== 'admin');
const need2fa = u => tfaRequired(u) && !(u.totp && u.totp.on) && !(u.passkeys || []).length;
const pubUser = u => ({ pin: !!u.pin, spoilerFree: !!u.spoilerFree, switcher: !!wsCfg().switcher, passkeys: (u.passkeys || []).length, email: u.email || '', weekly: !u.noWeekly, readyMail: !!u.readyMail, quiet: u.quiet || null, need2fa: need2fa(u), require2fa: !!u.require2fa, tfaRequired: tfaRequired(u), twofa: !!(u.totp && u.totp.on), id: u.id, name: u.name, role: u.role, access: u.access, perms: u.perms || null, notify: u.notify || '', dash: u.dash || null, reqLimit: u.reqLimit || null, autoApprove: !!u.autoApprove, plex: u.plex ? { name: u.plex.name } : null, hide: cleanHide(u.hide), restr: u.plexRules ? Object.fromEntries(['contentRating', 'contentRating!', 'label', 'label!'].filter(k => (u.plexRules[k] || []).length).map(k => [k, u.plexRules[k]])) : null, libs: u.plex ? { n: ((u.plexLibs || {}).mine || []).length, of: ((u.plexLibs || {}).all || []).length, limited: libLimited(u) } : null, plexName: u.plexName || '', lists: lists.enabled(), avatar: u.avatar ? `/api/avatar/${u.id}?v=${u.avatar.v}` : '', dataLimit: u.dataLimit || 0, streamLimit: u.streamLimit == null ? null : u.streamLimit, kids: u.kids ? { age: u.kids.age } : null, bedtime: BED.clean(u.bedtime), bedNow: BED.isNow(u.bedtime), screen: ST.clean(u.screen), screenToday: u.screen && u.role !== 'admin' ? screenOf(u) : null, limits: limitsOf(u), guestUntil: u.guestUntil || 0, guestEnded: !!u.guestEnded, audioLangs: u.audioLangs || [], subLang: u.subLang || '', seenCount: Object.keys(u.seen || {}).length });
// What the folders the apps report mean, in words (these are the container's own folders).
const DISK_NAMES = { '/media': 'Media library', '/data': 'Media library', '/downloads': 'Downloads', '/config': 'App data', '/': 'Container (Docker image)' };
const DISK_ORDER = ['Media library', 'Downloads', '', 'App data', 'Container (Docker image)'];
// ---------- Is there a newer GoatMediaStackarr or phone app? Asked of GitHub's latest release, at most every 6 hours ----------
const RELEASES_URL = process.env.RELEASES_URL || 'https://api.github.com/repos/bdlnaredi/goatmediastackarr/releases/latest';
let relCache = { t: 0, v: null };
const verParts = v => String(v || '').replace(/^v/, '').split(/[.-]/).slice(0, 3).map(n => parseInt(n, 10) || 0);
const isNewer = (a, b) => { const x = verParts(a), y = verParts(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
async function latestRelease() {
  if (Date.now() - relCache.t < (relCache.v ? 6 * 3600e3 : 1800e3)) return relCache.v;
  relCache.t = Date.now();
  try {
    const r = await fetch(RELEASES_URL, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'GoatMediaStackarr' } });
    if (!r.ok) return relCache.v;
    const d = await r.json(), apk = (d.assets || []).find(a => /\.apk$/i.test(a.name || ''));
    if (!d.tag_name) return relCache.v;
    relCache.v = { version: String(d.tag_name).replace(/^v/, '').slice(0, 40), url: /^https:\/\//.test(d.html_url || '') ? d.html_url : '', apk: apk && /^https:\/\//.test(apk.browser_download_url || '') ? apk.browser_download_url : '',
      published: d.published_at || '', notes: String(d.body || '').slice(0, 3000) };
    if (/^\d+\.\d+\.\d+$/.test(VERSION) && isNewer(relCache.v.version, VERSION) && db.settings.updFed !== relCache.v.version) {
      db.settings.updFed = relCache.v.version; feed('@admins', 'update', `GoatMediaStackarr ${relCache.v.version} is out`, `You have ${VERSION}. On Unraid open the Docker tab and click Update.`, 'update'); notify('update', `GoatMediaStackarr ${relCache.v.version} is out`, `You have ${VERSION}. On Unraid open the Docker tab and click Update.`).catch(() => {});
    }
  } catch {}
  return relCache.v;
}
const pubSvc = s => ({ id: s.id, type: s.type, name: s.name, url: s.url, managed: !!s.managed });

// ---------- What each person uses: the space their requests take on the disks, and what they watched ----------
// A profile picture is kept as one small file per person; the record only says its type and when it changed.
const AVD = path.join(DATA, 'avatars'), AVTYPES = { 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/webp': [0x52, 0x49, 0x46, 0x46] };
const avFile = u => path.join(AVD, String(u.id).replace(/\W/g, '') + '.img');
const arrGet = async (s, p) => { const r = await fetch(s.url.replace(/\/+$/, '') + p, { signal: AbortSignal.timeout(20000), headers: { 'X-Api-Key': s.apiKey || '' } }); if (!r.ok) throw new Error(s.name + ' returned ' + r.status); return r.json(); };
// Every movie and show in Sonarr and Radarr by its TMDB number, with its size on disk. Kept for five minutes.
let libIdx = { t: 0, v: null, p: null };
// Answers kept for a while: a fresh one is returned as it is; an older one is returned at once and refreshed in the
// background (so pages never wait on Sonarr or Radarr twice); only the first ever ask waits.
const swrMap = new Map();
function swr(key, freshMs, maxMs, fn) {
  const e = swrMap.get(key), now = Date.now();
  const run = () => { if (e && e.p) return e.p; const x = e || {}; x.max = maxMs; x.p = Promise.resolve().then(fn).then(v => { x.v = v; x.at = Date.now(); x.has = true; return v; }).finally(() => { x.p = null; }); swrMap.set(key, x); return x.p; };
  if (e && e.has && now - e.at < freshMs) return Promise.resolve(e.v);
  if (e && e.has && now - e.at < maxMs) { run().catch(() => {}); return Promise.resolve(e.v); }
  return run();
}
// Answers past their time are let go every 10 minutes (each search's answer used to be kept for good, so the server's
// memory grew with every search typed).
setInterval(() => { const now = Date.now(); for (const [k, e] of swrMap) if (!e.p && now - (e.at || 0) > Math.max(e.max || 0, 600000)) swrMap.delete(k); }, 600000).unref();
const swrDrop = pre => { for (const k of swrMap.keys()) if (k.startsWith(pre)) { const e = swrMap.get(k); if (e) e.at = 0; } };
// What Seerr knows about every title it has seen (requested, partly or fully on Plex/Jellyfin), kept 5 minutes.
let seerrMedia = { t: 0, v: null, p: null };
function seerrMediaMap() {
  if (seerrMedia.v && Date.now() - seerrMedia.t < (+process.env.SEERR_MEDIA_MS || 300000)) return Promise.resolve(seerrMedia.v);
  if (seerrMedia.p) return seerrMedia.p;
  const pr = (async () => {
    const out = { movie: new Map(), tv: new Map(), tvdb: new Map() };
    for (const sv of db.services.filter(x => x.type === 'seerr')) { try {
      for (let skip = 0, n = 0; n < 40; n++, skip += 100) {
        const d = await arrGet(sv, `/api/v1/media?take=100&skip=${skip}&filter=all&sort=added`), l = (d && d.results) || [];
        for (const x of l) { const k = x.mediaType === 'tv' ? 'tv' : 'movie', st = +x.status || 0;
          if (+x.tmdbId > 0) out[k].set(+x.tmdbId, Math.max(st, out[k].get(+x.tmdbId) || 0));
          if (k === 'tv' && +x.tvdbId > 0) out.tvdb.set(+x.tvdbId, Math.max(st, out.tvdb.get(+x.tvdbId) || 0)); }
        if (l.length < 100) break;
      }
    } catch {} }
    return out;
  })().then(out => { seerrMedia = { t: Date.now(), v: out, p: null }; return out; },
    () => { seerrMedia.p = null; return seerrMedia.v || { movie: new Map(), tv: new Map(), tvdb: new Map() }; });
  seerrMedia.p = pr; return pr;
}
// Marks list items (Discover) as available (5), partly available (4) or requested (2): from Sonarr/Radarr (has files,
// or added but not downloaded yet), from Seerr (on Plex or Jellyfin, or asked for) and from requests made here.
async function markHave(items, kind) {
  const [idx, sm] = await Promise.all([libIndex().catch(() => null), seerrMediaMap().catch(() => null)]), k = kind === 'tv' ? 'tv' : 'movie';
  return items.map(x => {
    const lib = idx && ((x.tmdb && idx[k].get(+x.tmdb)) || (k === 'tv' && x.tvdb && idx.tvdb.get(+x.tvdb))) || null;
    const ss = sm ? Math.max((x.tmdb && sm[k].get(+x.tmdb)) || 0, (k === 'tv' && x.tvdb && sm.tvdb.get(+x.tvdb)) || 0) : 0;
    const asked = db.requests.some(r => r.mediaType === k && x.tmdb && +r.mediaId === +x.tmdb && r.status !== 'declined');
    let available = ss >= 4 ? ss : 0;
    if (!available && lib) available = lib.size > 0 ? (k === 'tv' ? 4 : 5) : 2;
    if (k === 'tv' && lib && lib.size > 0 && ss === 5) available = 5;
    if (!available && (ss >= 2 || asked)) available = 2;
    return available ? { ...x, available, ...(lib ? { lib: { sid: lib.sid, id: lib.id } } : {}) } : x;
  });
}
// The sound languages of a film's file (Radarr reads them from the file), or of a show its original language, as names.
const LANG3 = { hin: 'Hindi', eng: 'English', tam: 'Tamil', tel: 'Telugu', mal: 'Malayalam', kan: 'Kannada', pan: 'Punjabi', ben: 'Bengali', mar: 'Marathi', guj: 'Gujarati', urd: 'Urdu', jpn: 'Japanese', kor: 'Korean', chi: 'Chinese', zho: 'Chinese', spa: 'Spanish', fre: 'French', fra: 'French', ger: 'German', deu: 'German', ita: 'Italian', rus: 'Russian', por: 'Portuguese', ara: 'Arabic', tur: 'Turkish', tha: 'Thai' };
const audioOf = (x, tv) => {
  const out = new Set(), f = x.movieFile || {}, mi = f.mediaInfo || {};
  if (!tv) {
    for (const p of String(mi.audioLanguages || '').split(/[\/,|]/).map(v => v.trim()).filter(Boolean)) out.add(LANG3[p.toLowerCase()] || (p.length > 3 ? p[0].toUpperCase() + p.slice(1) : p.toUpperCase()));
    if (!out.size) for (const l of f.languages || []) if (l && l.name && l.name !== 'Unknown') out.add(l.name);
  }
  if (!out.size && x.originalLanguage && x.originalLanguage.name && x.originalLanguage.name !== 'Unknown') out.add(x.originalLanguage.name);
  return [...out].slice(0, 6);
};
function libItem(s, x, prof) {
  const st = x.statistics || {}, img = (x.images || []).find(i => i.coverType === 'poster') || {}, tv = s.type === 'sonarr', rt = x.ratings || {};
  const rating = tv ? +rt.value || 0 : +((rt.imdb || {}).value || (rt.tmdb || {}).value || rt.value) || 0;
  return { id: x.id, tmdb: +x.tmdbId > 0 ? +x.tmdbId : 0, title: x.title, year: x.year, poster: img.remoteUrl || x.remotePoster, fanart: mediaUrl(s, x, 'fanart').url, overview: (x.overview || '').slice(0, 600),
    size: tv ? st.sizeOnDisk || 0 : x.sizeOnDisk || 0, missing: tv ? Math.max(0, (st.episodeCount || 0) - (st.episodeFileCount || 0)) : (x.monitored && !x.hasFile ? 1 : 0),
    monitored: !!x.monitored, status: x.status || '', genres: (x.genres || []).slice(0, 6), maker: (tv ? x.network : x.studio) || '', profile: prof[x.qualityProfileId] || '', profileId: +x.qualityProfileId || 0,
    added: x.added || '', rating, rt: tv ? 0 : Math.round(+((rt.rottenTomatoes || {}).value) || 0), runtime: x.runtime || 0, cert: x.certification || '', slug: cut(String(x.titleSlug || ''), 200), folder: cut(String(x.path || ''), 400),
    seasons: tv ? st.seasonCount || 0 : 0, have: tv ? st.episodeFileCount || 0 : (x.hasFile ? 1 : 0), total: tv ? st.episodeCount || 0 : 1, next: tv ? x.nextAiring || '' : '', audio: audioOf(x, tv) };
}
const inlibAgain = {};
const libIndex = () => {
  if (libIdx.v && Date.now() - libIdx.t < 300000) return Promise.resolve(libIdx.v);
  // An older index is used straight away while a new one is made.
  if (libIdx.v && Date.now() - libIdx.t < 6 * 3600e3) { if (!libIdx.p) libIndexBuild(); return Promise.resolve(libIdx.v); }
  return libIndexBuild();
};
function libIndexBuild() {
  if (!libIdx.p) libIdx.p = (async () => {
    const out = { movie: new Map(), tv: new Map(), tvdb: new Map() };
    await Promise.all(db.services.filter(s => s.type === 'radarr' || s.type === 'sonarr').map(async s => { try {
      const l = await arrGet(s, s.type === 'radarr' ? '/api/v3/movie' : '/api/v3/series'), k = s.type === 'radarr' ? 'movie' : 'tv';
      for (const x of Array.isArray(l) ? l : []) if (+x.tmdbId > 0) {
        const size = k === 'movie' ? +x.sizeOnDisk || 0 : +(x.statistics || {}).sizeOnDisk || 0, e = out[k].get(+x.tmdbId);
        if (e) e.size += size; else out[k].set(+x.tmdbId, { size, sid: s.id, id: x.id, slug: String(x.titleSlug || ''), cert: String(x.certification || ''), added: x.added || '' });
      }
      if (k === 'tv') for (const x of Array.isArray(l) ? l : []) if (+x.tvdbId > 0 && !out.tvdb.has(+x.tvdbId)) out.tvdb.set(+x.tvdbId, { size: +(x.statistics || {}).sizeOnDisk || 0, sid: s.id, id: x.id, tmdb: +x.tmdbId || 0 });
    } catch {} }));
    libIdx = { t: Date.now(), v: out, p: null }; return out;
  })().finally(() => { libIdx.p = null; });
  return libIdx.p;
}
// The space taken by what this person asked for (each title counted once, even if asked for twice).
const usedSpace = async u => {
  const idx = await libIndex(), seen = new Set(), items = []; let bytes = 0;
  for (const r of db.requests.filter(x => x.uid === u.id && x.status === 'approved')) {
    const k = r.mediaType + ':' + r.mediaId; if (seen.has(k)) continue; seen.add(k);
    const e = idx[r.mediaType === 'tv' ? 'tv' : 'movie'].get(+r.mediaId), size = e ? e.size : 0; bytes += size;
    items.push({ title: r.title, year: r.year, mediaType: r.mediaType, mediaId: r.mediaId, poster: r.poster, size });
  }
  return { bytes, items: items.sort((a, b) => b.size - a.size) };
};
const gbText = b => (b / 1e9 >= 100 ? Math.round(b / 1e9) : Math.round(b / 1e8) / 10) + ' GB';
// Watch time from Tautulli, for a person who signs in with Plex (or whose Plex name an admin entered).
const watchOf = async u => {
  const s = db.services.find(x => x.type === 'tautulli'), names = [u.plex && u.plex.name, u.plexName].filter(Boolean).map(x => String(x).trim().toLowerCase());
  if (!s || !names.length) return null;
  const t = async (cmd, extra = '') => { const r = await fetch(`${s.url.replace(/\/+$/, '')}/api/v2?apikey=${encodeURIComponent(s.apiKey || '')}&cmd=${cmd}${extra}`, { signal: AbortSignal.timeout(10000) });
    const d = await r.json().catch(() => null); if (!r.ok || !d || !d.response || d.response.result !== 'success') throw new Error('Tautulli'); return d.response.data; };
  const who = ((await t('get_users')) || []).find(x => names.includes(String(x.username || '').trim().toLowerCase()) || names.includes(String(x.friendly_name || '').trim().toLowerCase()));
  if (!who || !who.user_id) return [];
  const l = await t('get_user_watch_time_stats', '&query_days=1,7,30,0&user_id=' + encodeURIComponent(who.user_id));
  return (Array.isArray(l) ? l : []).map(x => ({ days: +x.query_days || 0, plays: +x.total_plays || 0, seconds: +x.total_time || 0 }));
};
// ---------- What a person has watched, as "movie:<tmdb>" / "tv:<tmdb>": what they brought in (Letterboxd, Netflix,
// Trakt), their own Jellyfin or Emby account, and Plex through Tautulli (or Plex's own history), matched to the library
// by name. Kept for half an hour per person. lib: the library titles ({ title, year, tmdb, tv }).
const seenCache = new Map();
async function seenSet(u, lib) {
  const hit = seenCache.get(u.id); if (hit && Date.now() - hit.at < 1800e3) return hit.v;
  const out = new Set(Object.keys(u.seen || {})), names = [u.name, u.plex && u.plex.name, u.plexName].filter(Boolean).map(x => String(x).trim().toLowerCase());
  const byName = (title, year, tv) => { const x = HIST.matchLib({ title, year: +year || 0, type: tv ? 'tv' : 'movie' }, lib); if (x) out.add((x.tv ? 'tv:' : 'movie:') + x.tmdb); };
  for (const sv of db.services.filter(isJF)) { try {
    const ju = ((await (await jfGet(sv, '/Users')).json()) || []).find(x => names.includes(String(x.Name || '').trim().toLowerCase())); if (!ju) continue;
    const l = (await (await jfGet(sv, `/Users/${ju.Id}/Items?Filters=IsPlayed&Recursive=true&IncludeItemTypes=Movie,Episode&Fields=ProviderIds&Limit=3000`)).json()).Items || [];
    for (const x of l) { if (x.Type === 'Movie') { const tm = +((x.ProviderIds || {}).Tmdb || 0); if (tm) out.add('movie:' + tm); else byName(x.Name, x.ProductionYear, false); } else if (x.SeriesName) byName(x.SeriesName, 0, true); }
  } catch {} }
  const tt = db.services.find(x => x.type === 'tautulli');
  if (tt) { try { const uid2 = await tautUserId(tt, u); if (uid2) { const d = await tautCmd(tt, 'get_history', `&user_id=${encodeURIComponent(uid2)}&length=3000`);
    for (const x of (d && d.data) || []) x.media_type === 'episode' ? byName(x.grandparent_title, 0, true) : byName(x.title, x.year, false); } } catch {} }
  else for (const sv of db.services.filter(x => x.type === 'plex')) { try {
    const acc = ((((await plexGet(sv, '/accounts')).MediaContainer) || {}).Account || []).find(x => names.includes(String(x.name || '').trim().toLowerCase()) || (u.role === 'admin' && +x.id === 1));
    if (!acc) continue;
    const h = (((await plexGet(sv, `/status/sessions/history/all?sort=viewedAt:desc&accountID=${encodeURIComponent(acc.id)}&X-Plex-Container-Start=0&X-Plex-Container-Size=3000`)).MediaContainer) || {}).Metadata || [];
    for (const x of h) x.type === 'episode' ? byName(x.grandparentTitle, 0, true) : byName(x.title, x.year, false);
  } catch {} }
  seenCache.set(u.id, { at: Date.now(), v: out }); return out;
}
// The library as titles with their details, for Surprise me and for matching names (kept for 10 minutes).
const libTitles = () => swr('libtitles', 600000, 6 * 3600e3, async () => (await Promise.all(db.services.filter(x => (x.type === 'sonarr' || x.type === 'radarr') && x.url && x.apiKey)
  .map(async sv => (await arrGet(sv, sv.type === 'sonarr' ? '/api/v3/series' : '/api/v3/movie').catch(() => [])).map(x => ({ ...libItem(sv, x, {}), sid: sv.id, tv: sv.type === 'sonarr' }))))).flat());

// ---------- Following an actor or director: a new film or show of theirs is told about (and can be asked for by
// itself). What they were already in when followed is not news. Checked twice a day.
async function personCredits(id) {
  const sv = db.services.find(x => x.type === 'seerr' && x.url && x.apiKey);
  let cr = sv ? await arrGet(sv, `/api/v1/person/${id}/combined_credits`).catch(() => null) : null;
  if (!cr && listKeys().tmdb) { const d = await lists.person(id).catch(() => null); cr = d && d.combined_credits; }
  if (!cr) throw new Error('No Seerr or TMDB key to look them up');
  const out = new Map(), MAIN = /^(Director|Screenplay|Writer|Creator|Novel)$/;
  for (const [list, crew] of [[cr.cast || [], false], [cr.crew || [], true]]) for (const x of list) {
    const type = x.mediaType || x.media_type, tid = +x.id; if (!['movie', 'tv'].includes(type) || !(tid > 0)) continue;
    if (crew ? !MAIN.test(x.job || '') : /\b(self|himself|herself|themselves|host|guest|narrator)\b/i.test(x.character || '')) continue;
    const g = x.genreIds || x.genre_ids || []; if ([10767, 10763, 10764].some(v => g.includes(v))) continue;   // talk, news, reality
    const date = String(x.releaseDate || x.release_date || x.firstAirDate || x.first_air_date || '');
    out.set(type + ':' + tid, { type, id: tid, title: cut(x.title || x.name || '', 200), date, poster: (pp => !pp ? '' : /^\/[\w./-]+$/.test(pp) ? 'https://image.tmdb.org/t/p/w342' + pp : /^https?:\/\//.test(pp) ? String(pp).slice(0, 600) : '')(x.posterPath || x.poster_path), role: cut(crew ? x.job : x.character, 80) });
  }
  return [...out.values()];
}
async function personTick() {
  const l = db.personFollows || []; if (!l.length) return;
  const byPerson = new Map(); for (const f of l) { if (!byPerson.has(f.id)) byPerson.set(f.id, []); byPerson.get(f.id).push(f); }
  const idx = await libIndex().catch(() => null);
  for (const [pid, fs] of byPerson) {
    let cr; try { cr = await personCredits(pid); } catch { continue; }
    for (const f of fs) {
      const u = userOf(f.uid); if (!u) continue;
      const told = new Set(f.told || []), fresh = cr.filter(c => !told.has(c.type + ':' + c.id));
      if (!f.told) { f.told = cr.map(c => c.type + ':' + c.id); continue; }   // the first look: what they were already in
      for (const c of fresh.slice(0, 5)) {
        const soon = c.date && c.date > new Date().toISOString().slice(0, 10);
        notifyUser(u, `New from ${f.name}`, `${c.title}${c.date ? ' (' + (soon ? 'out ' + c.date : c.date.slice(0, 4)) + ')' : ''}${c.role ? ' — ' + c.role : ''}.`, 'person', `title:${c.type}:${c.id}`).catch(() => {});
        // Asked for by itself, as a normal request from this person (it still waits for an admin when theirs do).
        if (f.auto && !(idx && idx[c.type].get(c.id)) && !db.requests.some(r => r.mediaType === c.type && +r.mediaId === c.id && r.status !== 'declined') && !u.kids) {
          const sk = db.services.find(x => x.type === 'seerr');
          if (sk) { const x = { id: uid(), sid: sk.id, uid: u.id, user: u.name, mediaType: c.type, mediaId: c.id, title: c.title, year: c.date.slice(0, 4), poster: c.poster, status: 'pending', at: Date.now(), via: 'person' };
            if (u.role === 'admin' || u.autoApprove) { try { await fetch(sk.url.replace(/\/+$/, '') + '/api/v1/request', { method: 'POST', headers: { 'X-Api-Key': sk.apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ mediaType: c.type, mediaId: c.id, ...(c.type === 'tv' ? { seasons: 'all' } : {}) }), signal: AbortSignal.timeout(20000) }).then(r => { if (!r.ok) throw new Error(); return r.json(); }).then(d => { x.seerrId = d && d.id; x.status = 'approved'; x.stage = 'approved'; }); } catch {} }
            else feed('@admins', 'request', 'New request', `${u.name} follows ${f.name}: ${c.title} was asked for by itself`, 'requests', x.id);
            db.requests.push(x); audit(u.name, 'Requested (following ' + f.name + ')', c.title); }
        }
      }
      f.told = [...told, ...fresh.map(c => c.type + ':' + c.id)].slice(-1500); f.checked = Date.now();
    }
  }
  save();
}
setInterval(() => personTick().catch(() => {}), +process.env.PERSON_MS || 12 * 3600e3).unref();
setTimeout(() => personTick().catch(() => {}), +process.env.PERSON_FIRST_MS || 120000).unref();

// ---------- Year in review ("Wrapped"): a person's year (or everyone's) from Tautulli's history and the requests.
const tautOf = () => db.services.find(x => x.type === 'tautulli');
const tautCmd = async (s, cmd, extra = '') => { const r = await fetch(`${s.url.replace(/\/+$/, '')}/api/v2?apikey=${encodeURIComponent(s.apiKey || '')}&cmd=${cmd}${extra}`, { signal: AbortSignal.timeout(20000) });
  const d = await r.json().catch(() => null); if (!r.ok || !d || !d.response || d.response.result !== 'success') throw new Error('Tautulli did not answer'); return d.response.data; };
const tautUserId = async (s, u) => { const names = [u.plex && u.plex.name, u.plexName, u.name].filter(Boolean).map(x => String(x).trim().toLowerCase());
  const who = ((await tautCmd(s, 'get_users')) || []).find(x => names.includes(String(x.username || '').trim().toLowerCase()) || names.includes(String(x.friendly_name || '').trim().toLowerCase())); return who ? who.user_id : null; };
async function yearRows(s, year, userId) {
  const out = [];
  for (let start = 0; start < 20000; start += 1000) {
    const d = await tautCmd(s, 'get_history', `&after=${year - 1}-12-31&before=${year + 1}-01-01&length=1000&start=${start}${userId ? '&user_id=' + encodeURIComponent(userId) : ''}`);
    const l = (d && d.data) || []; out.push(...l); if (l.length < 1000) break;
  }
  return out.filter(x => new Date((+x.date || +x.started || 0) * 1000).getFullYear() === year);
}
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function yearStats(rows) {
  const secs = x => +x.play_duration || +x.duration || 0, ep = x => x.media_type === 'episode';
  const top = (l, key, thumb) => { const m = new Map(); for (const x of l) { const k = key(x); if (!k) continue; const e = m.get(k) || { title: cut(k, 120), plays: 0, seconds: 0, thumb: thumb(x) }; e.plays++; e.seconds += secs(x); m.set(k, e); }
    return [...m.values()].sort((a, b) => b.seconds - a.seconds || b.plays - a.plays).slice(0, 5); };
  const days = Array(7).fill(0), hours = Array(24).fill(0), months = Array(12).fill(0), binge = new Map();
  for (const x of rows) { const d = new Date((+x.date || +x.started) * 1000), t = secs(x); days[d.getDay()] += t; hours[d.getHours()] += t; months[d.getMonth()] += t;
    if (ep(x)) { const k = d.toDateString() + '|' + x.grandparent_title; const e = binge.get(k) || { title: cut(x.grandparent_title, 120), date: d.toISOString().slice(0, 10), episodes: 0 }; e.episodes++; binge.set(k, e); } }
  const b = [...binge.values()].sort((a, b2) => b2.episodes - a.episodes)[0], first = rows.slice().sort((a, b2) => (+a.date || +a.started) - (+b2.date || +b2.started))[0];
  const people = top(rows, x => x.friendly_name || x.user, () => '').map(({ thumb, ...x }) => x);
  return { plays: rows.length, seconds: rows.reduce((a, x) => a + secs(x), 0), episodes: rows.filter(ep).length, movies: rows.filter(x => x.media_type === 'movie').length,
    topShows: top(rows.filter(ep), x => x.grandparent_title, x => String(x.grandparent_thumb || '')), topMovies: top(rows.filter(x => x.media_type === 'movie'), x => x.title + (x.year ? ` (${x.year})` : ''), x => String(x.thumb || '')),
    day: days.some(Boolean) ? DAYS[days.indexOf(Math.max(...days))] : '', hour: hours.some(Boolean) ? hours.indexOf(Math.max(...hours)) : null, months: months.map(v => Math.round(v / 60)),
    binge: b && b.episodes >= 3 ? b : null, first: first ? { title: cut(first.full_title || first.title, 160), date: new Date((+first.date || +first.started) * 1000).toISOString().slice(0, 10) } : null,
    devices: top(rows, x => x.player || x.platform, () => '').slice(0, 3).map(x => x.title), people };
}
const wrapCache = new Map();
// u = a person, or null for everyone on the server.
async function wrapped(year, u) {
  const key = year + ':' + (u ? u.id : '*') + ':' + ((tautOf() || {}).id || ''), c = wrapCache.get(key); if (c && Date.now() - c.at < 3600e3) return c.v;
  const inYear = r => new Date(r.at).getFullYear() === year, mine = db.requests.filter(r => inYear(r) && (!u || r.uid === u.id));
  const v = { year, name: u ? u.name : 'Everyone', watch: null, note: '', sid: '',
    requests: { made: mine.length, ready: mine.filter(r => r.stage === 'available').length, movies: mine.filter(r => r.mediaType === 'movie').length, shows: mine.filter(r => r.mediaType === 'tv').length,
      people: u ? undefined : Object.entries(mine.reduce((a, r) => (a[r.user] = (a[r.user] || 0) + 1, a), {})).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, n]) => ({ name, n })) } };
  const s = tautOf();
  if (!s) v.note = 'Add Tautulli under Settings, Apps to see what was watched.';
  else try {
    const id = u ? await tautUserId(s, u) : null;
    if (u && !id) v.note = 'Tautulli does not know your Plex name. An admin can enter it under Users.';
    else {
      const rows = await yearRows(s, year, id); v.watch = yearStats(rows); v.sid = s.id;
      if (u) { delete v.watch.people;
        // Their totals count everything they watched; the titles shown leave out what they may not see (other libraries, hidden labels).
        if (u.role !== 'admin') { const w = yearStats(await statsVisible(u, rows, tautKey, true)); Object.assign(v.watch, { topShows: w.topShows, topMovies: w.topMovies, binge: w.binge, first: w.first }); } }
    }
  } catch (e) { v.note = e.message; }
  if (!u) { const idx = await libIndex().catch(() => null); if (idx) { let mv = 0, tv = 0; for (const k of ['movie', 'tv']) for (const e of idx[k].values()) if (e.added && new Date(e.added).getFullYear() === year) k === 'movie' ? mv++ : tv++; v.added = { movies: mv, shows: tv }; } }
  if (v.watch || !s) wrapCache.set(key, { at: Date.now(), v }); if (wrapCache.size > 60) wrapCache.delete(wrapCache.keys().next().value);
  return v;
}
const usageOf = async u => {
  const now = Date.now(), mine = db.requests.filter(r => r.uid === u.id), n = st => mine.filter(r => r.status === st).length;
  const [space, watch] = await Promise.all([usedSpace(u).catch(() => null), watchOf(u).catch(() => null)]);
  return { id: u.id, name: u.name, requests: { total: mine.length, month: mine.filter(r => r.at > now - 30 * DAY).length, approved: n('approved'), pending: n('pending'), declined: n('declined') },
    reqLimit: u.reqLimit || null, space: space ? { bytes: space.bytes, items: space.items.slice(0, 12) } : null, limitGb: u.dataLimit || 0, watch, stream: streamSummary(u),
    devices: [...sessions.values()].filter(v => v.uid === u.id).length };
};

// ---------- GoatMediaStackarr: apps that live inside this container ----------
// The container writes managed.json with each built-in engine's address and keys. Those engines are kept in
// sync here automatically, so nobody has to type an address or API key. Apps added by hand are never touched.
const GOAT_MANAGED = process.env.GOAT_MANAGED || '', GOAT_RUN = process.env.GOAT_RUN || '/run/goat', GOAT_WIRED = process.env.GOAT_WIRED || '';
let goatMtime = 0;
const goatSync = () => {
  // Demo mode with GOAT_MANAGED set (used for screenshots): treat the pretend apps as built-in ones.
  if (DEMO && GOAT_MANAGED) { for (const x of db.services) if (!x.managed && !['unraid', 'jackett', 'readarr', 'plex'].includes(x.type)) x.managed = x.type; return; }
  if (!GOAT_MANAGED || DEMO) return;
  let st; try { st = fs.statSync(GOAT_MANAGED); } catch { return; }
  if (st.mtimeMs === goatMtime) return;
  let m; try { m = JSON.parse(fs.readFileSync(GOAT_MANAGED, 'utf8')); } catch { return; }
  goatMtime = st.mtimeMs;
  const want = (m.services || []).filter(x => x && x.key && KINDS.includes(x.type));
  let changed = false;
  for (const w of want) {
    // One added by hand for the same built-in app (the same address) becomes the built-in one, rather than a second.
    const local = u => String(u || '').replace(/\/+$/, '').replace('//localhost', '//127.0.0.1');
    let s = db.services.find(x => x.managed === w.key);
    if (!s) { s = db.services.find(x => !x.managed && x.type === w.type && local(x.url) === local(w.url)); if (s) { s.managed = w.key; changed = true; } }
    const fields = { type: w.type, url: w.url, apiKey: w.apiKey || '', user: w.user || '', pass: w.pass || '' };
    if (!s) { db.services.push({ id: uid(), name: w.name, managed: w.key, ...fields }); changed = true; continue; }
    for (const [k, v] of Object.entries(fields)) if (s[k] !== v) { s[k] = v; changed = true; }
  }
  const keep = new Set(want.map(w => w.key)), gone = db.services.filter(x => x.managed && !keep.has(x.managed)).map(x => x.id);
  if (gone.length) { db.services = db.services.filter(x => !gone.includes(x.id)); db.users.forEach(u => u.access = (u.access || []).filter(a => !gone.includes(a))); changed = true; }
  if (changed) save();
};
// The addresses people use in their browser, for the links the apps themselves show (Seerr's "Open in Sonarr" and
// "Play on Jellyfin"): this page's own address (the Unraid server's), or the ones set for outside the home. The apps
// keep talking to each other inside the container; only their links change. Written next to the database, and the
// wiring runs again when they change.
const goatLinks = () => {
  if (!GOAT_MANAGED || DEMO) return;
  const pu = baseUrl(); let u; try { u = new URL(pu); } catch { return; }
  const o = (db.settings || {}).outside || {}, h = `${u.protocol}//${u.hostname}`;
  const want = JSON.stringify({ base: pu, jellyfin: o.jellyfin || `${h}:8096`, seerr: o.seerr || `${h}:5055`, plex: o.plex || `${h}:32400` });
  const f = path.join(DATA, 'links.json'); let old = ''; try { old = fs.readFileSync(f, 'utf8'); } catch {}
  if (want === old) return;
  try { fs.writeFileSync(f, want); } catch { return; }
  // Changed, or the first time while the wiring is not running: run it again so the apps get the new links.
  const w = goatRead(process.env.GOAT_WIRED || path.join(GOAT_CONFIG, 'goat', 'wired.json'));
  if (old || (w && w.running === false)) goatControl({ cmd: 'rewire' }).catch(() => {});
};
const GOAT_CONFIG = process.env.GOAT_CONFIG_DIR || '/config', GOAT_SOCK = process.env.GOAT_CONTROL_SOCK || path.join(GOAT_RUN, 'control.sock');
// The container's settings helper (goat/settings.js). Missing when the interface runs on its own, as plain MediaHub.
// The PIA helper (the region list for the VPN settings), found the same way as the settings.
const AL2 = require('./lib/applogs');
const goatEngines = (() => { for (const p of [process.env.GOAT_BIN && path.join(process.env.GOAT_BIN, 'engines.js'), path.join(__dirname, '..', 'bin', 'engines.js'), path.join(__dirname, '..', 'goat', 'engines.js')]) { try { if (p && fs.existsSync(p)) return require(p); } catch {} } return null; })();
// What each part of the stack is called in Logs (the apps, and the parts that are not apps).
const STACK_LOG_NAMES = { ui: 'GoatMediaStackarr', vpn: 'VPN', wire: 'App connections', sitefetch: 'Site browser', 'rutorrent-web': 'ruTorrent (web page)', 'deluge-web': 'Deluge (web page)' };
const stackLogName = n => STACK_LOG_NAMES[n] || ((goatEngines && goatEngines.ENGINES[n] || {}).name) || n;
// Apps added under Settings → Apps whose logs their API can give.
const LOG_TYPES = ['sonarr', 'radarr', 'lidarr', 'readarr', 'prowlarr', 'qbittorrent', 'sabnzbd', 'bazarr', 'tautulli', 'seerr'];
// ---------- Push notifications for the web app (installed on a phone or a computer, or just a browser tab that allowed
// them): each item of the bell goes to that person's browsers too, encrypted for each one (lib/webpush.js).
const WP = require('./lib/webpush');
const PUSH_PATH = { requests: '/requests', stack: '/stack', hl: '/health', health: '/health', settings: '/settings', logs: '/logs', update: '/settings/about', unraid: '/unraid', upgrades: '/health', downloads: '/downloads', suggestions: '/suggestions', upcoming: '/upcoming', notifications: '/' };
function vapidKeys() { const s = db.settings || (db.settings = {}); if (!s.vapid || !s.vapid.pub || !s.vapid.priv) { s.vapid = WP.keys(); save(); } return s.vapid; }
function pushOut(x) {
  const subs = db.pushSubs || []; if (!x || !subs.length) return;
  const to = x.to === '@admins' ? new Set(db.users.filter(u => u.role === 'admin').map(u => u.id)) : new Set([x.to]);
  // Quiet hours: only problems reach a browser at night; the rest stays in the bell.
  if (x.kind !== 'problem') for (const id of [...to]) { const u = db.users.find(y => y.id === id); if (u && quietNow(u.quiet)) to.delete(id); }
  const mine = subs.filter(sb => to.has(sb.uid)); if (!mine.length) return;
  const k = vapidKeys(), msg = { title: x.title, body: x.body, url: String(x.link || '').startsWith('party:') ? '/party/' + x.link.slice(6) : PUSH_PATH[x.link] || '/', tag: x.kind + ':' + (x.ref || x.id), kind: x.kind };
  for (const sb of mine) WP.send(sb, msg, k, { subject: 'mailto:' + ((db.users.find(u => u.role === 'admin') || {}).email || 'admin@localhost') }).then(r => {
    if (r.gone) { db.pushSubs = (db.pushSubs || []).filter(y => y !== sb); save(); } else if (r.ok) sb.last = Date.now();
  }).catch(() => {});
}
// ---------- Alerts from the logs: when an app writes errors again and again (5 in 15 minutes unless changed under
// Alerts), admins hear about it once, then not again for that app for 6 hours.
async function logAlertTick() {
  const a = db.alerts || {}, n = a.logCount || 5, mins = a.logMins || 15, since = Date.now() - mins * 60000;
  if (a.logCount === 0) return;
  const admin = db.users.find(u => u.role === 'admin'); if (!admin) return;
  const r = await botApi(admin, 'GET', `/api/logs?src=all&level=error&lines=2000`); if (r.status !== 200) return;
  const src = (await botApi(admin, 'GET', '/api/logs/sources')).data.sources || [], name = id => (src.find(x => x.id === id) || {}).name || id;
  const by = {}; for (const l of r.data.lines || []) if (l.t >= since) (by[l.src] = by[l.src] || []).push(l);
  const seen = db.logAlerted || (db.logAlerted = {}); let changed = false;
  for (const [id, l] of Object.entries(by)) {
    if (l.length < n || Date.now() - (seen[id] || 0) < 6 * 3600e3 || (a.logIgnore || []).includes(id)) continue;
    seen[id] = Date.now(); changed = true;
    const last = cut(l[l.length - 1].msg.split('\n')[0], 300), app = name(id);
    feed('@admins', 'problem', `${app} keeps writing errors`, `${l.length} in ${mins} minutes. Last: ${last}`, 'logs');
    notify('logErrors', `${app} keeps writing errors`, `${app} wrote ${l.length} errors in the last ${mins} minutes. The last one: ${last}`, null, { app, errors: l.length, minutes: mins, last_error: last }).catch(() => {});
  }
  if (changed) save();
}
const goatPia = (() => { for (const p of [process.env.GOAT_BIN && path.join(process.env.GOAT_BIN, 'pia.js'), path.join(__dirname, '..', 'bin', 'pia.js'), path.join(__dirname, '..', 'goat', 'pia.js')]) { try { if (p && fs.existsSync(p)) return require(p); } catch {} } return null; })();
let piaRegions = null;
// Backups of the whole stack (goat/stackbackup.js): read here for the list and downloads; made and put back by the control service.
const goatSB = (() => { for (const p of [process.env.GOAT_BIN && path.join(process.env.GOAT_BIN, 'stackbackup.js'), path.join(__dirname, '..', 'bin', 'stackbackup.js'), path.join(__dirname, '..', 'goat', 'stackbackup.js')]) { try { if (p && fs.existsSync(p)) return require(p); } catch {} } return null; })();
const sbJob = () => goatRead(path.join(GOAT_RUN, 'stackbackup.json'));
let sbSeen = 0;
// A backup started by the schedule: when it ends, admins hear how it went (a failure always, a success only in the bell).
const sbWatch = () => { const j = sbJob(); if (!j || j.running || !j.finished || j.finished <= sbSeen) return; sbSeen = j.finished; if (!db.settings.stackBackup) return;
  db.settings.stackBackup.lastResult = { ok: !!j.ok, at: j.finished, kind: j.kind, error: j.error || '', name: (j.result && (j.result.name || j.result.before)) || '' }; save();
  if (!j.ok) { feed('@admins', 'problem', j.kind === 'restore' ? 'Restore failed' : 'Backup failed', j.error || 'unknown problem', 'settings'); notify('backup', j.kind === 'restore' ? 'Restore failed' : 'Backup of the stack failed', j.error || 'unknown problem').catch(() => {}); }
  else if (j.kind === 'backup' && j.auto) feed('@admins', 'info', 'Backup made', j.result && j.result.name || '', 'settings');
  if (j.ok && j.kind === 'backup' && j.result && j.result.name && goatSB) cloudCopy(path.join(goatSB.DIR(), j.result.name), j.result.name).catch(() => {}); };
const goatSettings = (() => { for (const p of [process.env.GOAT_BIN && path.join(process.env.GOAT_BIN, 'settings.js'), path.join(__dirname, '..', 'bin', 'settings.js'), path.join(__dirname, '..', 'goat', 'settings.js')]) { try { if (p && fs.existsSync(p)) return require(p); } catch {} } return null; })();
const goatRead = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const goatVpnFiles = () => { try { return fs.readdirSync(path.join(GOAT_CONFIG, 'vpn')).filter(f => /\.(conf|ovpn)$/i.test(f) && f !== 'credentials.conf'); } catch { return []; } };
const goatStatus = () => {
  const sec = goatRead(path.join(GOAT_CONFIG, 'goat', 'secrets.json')) || {};
  return { vpn: goatRead(path.join(GOAT_RUN, 'vpn.json')) || { enabled: false, state: 'off' }, wired: GOAT_WIRED ? goatRead(GOAT_WIRED) : null,
    versions: appVersions(), appUpdates: (db.appUpdates || []).slice(0, 5),
    engines: [...db.services.filter(x => x.managed).map(x => ({ id: x.id, key: x.managed, name: x.name, version: appVersions()[x.managed] || '', ok: health[x.id] ? health[x.id].ok : null, stopped: (goatRead(path.join(GOAT_RUN, 'stopped.json')) || []).includes(x.managed) })),
      ...((GOAT_MANAGED && (goatRead(GOAT_MANAGED) || {}).extras) || []).map(x => ({ key: x.key, name: x.name, ok: null, stopped: (goatRead(path.join(GOAT_RUN, 'stopped.json')) || []).includes(x.key) }))],
    settings: goatSettings ? goatSettings.view() : null, vpnFiles: goatVpnFiles(), container: !!GOAT_MANAGED, outside: { ...((db.settings || {}).outside || {}) },
    // Only for the apps that run here (a login made before stays saved, for when the app is turned on again).
    logins: { jellyfin: sec.jellyfinUser && db.services.some(x => x.managed === 'jellyfin') ? { user: sec.jellyfinUser, pass: sec.jellyfinPass } : null,
      qbittorrent: sec.qbitUser && db.services.some(x => x.managed === 'qbittorrent') ? { user: sec.qbitUser, pass: sec.qbitPass } : null,
      rutorrent: sec.rutorrentPass && db.services.some(x => x.managed === 'rutorrent') ? { user: sec.rutorrentUser, pass: sec.rutorrentPass } : null,
      deluge: sec.delugePass && db.services.some(x => x.managed === 'deluge') ? { user: '(password only)', pass: sec.delugePass } : null,
      emby: sec.embyPass && db.services.some(x => x.managed === 'emby') ? { user: sec.embyUser, pass: sec.embyPass } : null,
      wizarr: sec.wizarrPass && db.services.some(x => x.managed === 'wizarr') ? { user: sec.wizarrUser, pass: sec.wizarrPass } : null,
      posterr: (appsAutoSt().posterr || {}).pass && extraOn('posterr') ? { user: '(password only)', pass: appsAutoSt().posterr.pass } : null } };
};
// For the setup checklist: how many indexers the built-in Prowlarr has and how many news servers SABnzbd has.
// null when that app is off or not answering.
const goatCounts = async () => {
  const pr = db.services.find(x => x.managed === 'prowlarr'), sb = db.services.find(x => x.managed === 'sabnzbd');
  const [indexers, newsServers] = await Promise.all([
    pr ? fetch(`${pr.url.replace(/\/+$/, '')}/api/v1/indexer`, { headers: { 'X-Api-Key': pr.apiKey || '' }, signal: AbortSignal.timeout(5000) })
      .then(r => r.ok ? r.json() : null).then(l => Array.isArray(l) ? l.length : null).catch(() => null) : null,
    sb ? sabGet(sb, 'mode=get_config&section=servers').then(j => (((j || {}).config || {}).servers || []).length).catch(() => null) : null]);
  return { indexers, newsServers };
};
// Talks to the container's control service (goat/control.js) over its private socket.
const goatControl = msg => new Promise(resolve => {
  const sock = require('net').connect(GOAT_SOCK); let buf = '';
  const done = r => { try { sock.destroy(); } catch {} resolve(r); };
  sock.setTimeout(150000, () => done({ ok: false, error: 'The control service did not answer in time' }));
  sock.on('connect', () => sock.write(JSON.stringify(msg) + '\n'));
  sock.on('data', d => { buf += d; const nl = buf.indexOf('\n'); if (nl !== -1) { try { done(JSON.parse(buf.slice(0, nl))); } catch { done({ ok: false, error: 'Bad reply' }); } } });
  sock.on('error', e => done({ ok: false, error: 'The control service is not running (' + e.code + ')' }));
});
// Importing from an existing stack: one job at a time, run in the background, polled by the Stack page.
const importer = require('./lib/importer');
const changelog = require('./lib/changelog'), faq = require('./lib/faq');
let goatImport = null;
const goatTarget2 = kind => { const t = db.services.find(x => x.managed === kind); return t ? { url: t.url, apiKey: t.apiKey } : null; };
// This server's own public address, to compare with the VPN's for the leak test.
const goatPublicIp = async () => {
  const t = await (await fetch(process.env.GOAT_IPCHECK_URL || 'https://1.1.1.1/cdn-cgi/trace', { signal: AbortSignal.timeout(8000) })).text();
  const g = k => ((t.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1] || '');
  return { ip: g('ip'), country: g('loc') };
};
// No media server inside the container: Seerr signs in through the Plex server added under Settings, then Apps
// (the one used for Plex sign-in if there are several). Its address and token are passed on, and the apps connected again.
const goatOwnPlex = () => {
  if (!goatSettings || !GOAT_MANAGED || DEMO) return;
  if (db.services.some(x => x.managed === 'jellyfin' || x.managed === 'plex')) return;
  const own = db.services.filter(x => x.type === 'plex' && !x.managed && x.url && x.apiKey);
  const c = db.settings.plexLogin || {}, p = own.find(x => x.id === c.sid) || own[0];
  if (!p) return;
  const url = p.url.replace(/\/+$/, ''), cur = goatSettings.read().plex || {};
  if (cur.url === url && cur.token === p.apiKey) return;
  try { goatSettings.update({ plex: { url, token: p.apiKey } }); } catch (e) { console.log('[goat] could not pass your Plex server on to Seerr:', e.message); return; }
  console.log(`[goat] Seerr and Tautulli will use your Plex server at ${url}; connecting the apps again.`);
  goatControl({ cmd: 'rewire' }).then(() => db.services.some(x => x.managed === 'tautulli') && goatControl({ cmd: 'restart', engine: 'tautulli' }));
};
goatSync(); goatOwnPlex();
// ---- The built-in Wizarr sets itself up (goat/wizarr-setup.py): its admin account (login on the Stack page), your
// Plex, Jellyfin and Emby with their libraries, and the API key this interface uses. Only what is missing is added;
// a Wizarr set up by hand keeps its own settings. Runs again when a media server is added or changed.
const goatOrder = (() => { for (const p of [process.env.GOAT_BIN && path.join(process.env.GOAT_BIN, 'start-order.js'), path.join(__dirname, '..', 'bin', 'start-order.js'), path.join(__dirname, '..', 'goat', 'start-order.js')]) { try { if (p && fs.existsSync(p)) return require(p); } catch {} } return null; })();
const portAnswers = port => new Promise(ok => { const c = require('net').connect({ host: '127.0.0.1', port }, () => { c.destroy(); ok(true); }); c.on('error', () => ok(false)); c.setTimeout(1000, () => { c.destroy(); ok(false); }); });
async function goatStartup() {
  if (!goatOrder || !goatEngines) return { steps: [], active: false };
  let on = []; try { on = goatEngines.enabled(process.env.GOAT_TEST_AGE ? { ...process.env, DEMO: '' } : process.env); } catch { on = String(process.env.GOAT_ENGINES || '').split(','); }
  const age = goatOrder.containerAge(), name = k => (goatEngines.ENGINES[k] || {}).name || k;
  const read = k => { try { return JSON.parse(fs.readFileSync(path.join(goatOrder.DIR, k + '.json'), 'utf8')); } catch { return null; } };
  const steps = await Promise.all(goatOrder.ORDER.map(async (apps, i) => ({ n: i + 1, apps: await Promise.all(apps.filter(a => on.includes(a)).map(async a => {
    const f = read(a), port = goatOrder.PORT[a], up = port ? await portAnswers(port) : null;
    const state = up ? 'ready' : !f ? 'queued' : f.state === 'waiting' ? 'waiting' : up === null ? 'running' : 'starting';
    return { key: a, name: name(a), state, waiting: state === 'waiting' ? (f.waiting || []).map(name) : [], late: (f && f.late || []).map(name), since: f && f.at || 0 };
  })) })));
  const list = steps.filter(x => x.apps.length);
  // Shown while the container is in its first minutes and something is not ready yet.
  return { steps: list, age: Math.round(age), active: age < 900 && list.some(x => x.apps.some(a => a.state !== 'ready' && a.state !== 'running')) };
}
let wzLast = { sig: '', at: 0, ok: false, busy: false, out: null };
async function wizarrAuto(force) {
  const wz = db.services.find(x => x.managed === 'wizarr'); if (!wz || DEMO || !GOAT_MANAGED) return null;
  const py = process.env.WIZARR_PYTHON || '/opt/wizarr/.venv/bin/python', script = path.join(process.env.GOAT_BIN || '/opt/goat/bin', 'wizarr-setup.py');
  if (!fs.existsSync(py) || !fs.existsSync(script) || wzLast.busy) return null;
  const sec = goatRead(path.join(GOAT_CONFIG, 'goat', 'secrets.json')) || {}, o = (db.settings || {}).outside || {};
  const servers = db.services.filter(x => isMS(x) && x.url && x.apiKey).map(x => ({ type: x.type, name: x.name || x.type, url: x.url, key: x.apiKey, external: o[x.type] || '' }));
  const input = { user: sec.wizarrUser || '', pass: sec.wizarrPass || '', key: sec.wizarrKey || wz.apiKey || '', servers };
  const sig = crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex');
  // Done for these settings; a failure is tried again after two minutes.
  if (!force && sig === wzLast.sig && (wzLast.ok || Date.now() - wzLast.at < 120e3)) return wzLast.out;
  // Wizarr makes its database when it starts: wait until it answers.
  try { await fetch(wz.url.replace(/\/+$/, '') + '/static/', { signal: AbortSignal.timeout(4000) }); } catch { return null; }
  wzLast.busy = true;
  try {
    const out = await new Promise(ok => {
      const ch = require('child_process').execFile(py, [script], { cwd: path.dirname(path.dirname(py)) === '/opt/wizarr/.venv' ? '/opt/wizarr' : undefined, timeout: 180e3, maxBuffer: 1 << 20,
        env: { ...process.env, WZ: JSON.stringify(input), HOME: path.join(GOAT_CONFIG, 'wizarr'), FLASK_APP: 'run.py', LOG_LEVEL: 'WARNING' } }, (e, so, se) => {
        let j = null; try { j = JSON.parse(String(so).trim().split('\n').pop()); } catch {}
        ok(j || { error: (se || (e && e.message) || 'no answer').toString().trim().split('\n').slice(-1)[0].slice(0, 300) });
      });
      ch.on('error', () => {});
    });
    wzLast = { sig, at: Date.now(), ok: !out.error && out.admin !== '' && out.key !== '', busy: false, out };
    if (out.admin === 'made' || (out.servers || []).length || out.key === 'made') audit('GoatMediaStackarr', 'Wizarr set up', [out.admin === 'made' && 'admin account made', (out.servers || []).length && 'added ' + out.servers.join(', '), out.key === 'made' && 'API key made'].filter(Boolean).join('; '));
    for (const w of out.warn || []) console.error('Wizarr setup:', w);
    if (out.error) console.error('Wizarr setup:', out.error);
    return out;
  } finally { wzLast.busy = false; }
}
// ---- Tunarr, SuggestArr and Posterr set themselves up from the stack, once: Tunarr gets your Plex (or Jellyfin) as
// its media source; SuggestArr gets Seerr and your media server in its settings (you finish its set-up on its page);
// Posterr gets Plex, Sonarr and Radarr, and a password of its own (its standard one is the same for everyone).
const extraOn = k => { const m = GOAT_MANAGED ? goatRead(GOAT_MANAGED) : null; return !!(m && (m.extras || []).some(x => x.key === k)); };
const appsAutoSt = () => db.settings.appsAuto || (db.settings.appsAuto = {});
let appsAutoBusy = false;
async function appsAuto() {
  if (DEMO || !GOAT_MANAGED || appsAutoBusy) return; appsAutoBusy = true;
  try {
    const st = appsAutoSt(); let E; try { E = require(path.join(process.env.GOAT_BIN || '/opt/goat/bin', 'engines.js')).ENGINES; } catch { E = require('../goat/engines.js').ENGINES; }
    const px = db.services.find(x => x.type === 'plex' && x.url && x.apiKey), jf = db.services.find(x => x.type === 'jellyfin' && x.url && x.apiKey);
    const son = db.services.find(x => x.type === 'sonarr' && x.url && x.apiKey), rad = db.services.find(x => x.type === 'radarr' && x.url && x.apiKey), sr = db.services.find(x => x.type === 'seerr' && x.url && x.apiKey);
    const local = k => `http://127.0.0.1:${E[k].port}`;
    // Tunarr: a media source, when it has none.
    if (extraOn('tunarr') && !st.tunarr && (px || jf)) try {
      const have = await (await fetch(local('tunarr') + '/api/media-sources', { signal: AbortSignal.timeout(5000) })).json();
      if (Array.isArray(have) && !have.length) {
        const sv = px || jf, body = sv.type === 'plex'
          ? { type: 'plex', name: sv.name || 'Plex', uri: sv.url.replace(/\/+$/, ''), accessToken: sv.apiKey, userId: null, username: null, pathReplacements: [], sendPlayStatusUpdates: false, sendGuideUpdates: false }
          : { type: 'jellyfin', name: sv.name || 'Jellyfin', uri: sv.url.replace(/\/+$/, ''), accessToken: sv.apiKey, userId: null, username: null, pathReplacements: [], sendPlayStatusUpdates: false };
        const r = await fetch(local('tunarr') + '/api/media-sources', { method: 'POST', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (r.ok) { st.tunarr = { at: Date.now(), source: sv.name }; save(); audit('GoatMediaStackarr', 'Tunarr set up', 'media source ' + (sv.name || sv.type)); }
      } else if (Array.isArray(have)) { st.tunarr = { at: Date.now(), source: 'yours' }; save(); }
    } catch {}
    // SuggestArr: its settings, before its own set-up is finished (written as JSON, which YAML reads too).
    const sf = path.join(GOAT_CONFIG, 'suggestarr', 'config.yaml');
    if (extraOn('suggestarr') && !st.suggestarr && sr && (px || jf)) try {
      let cur = ''; try { cur = fs.readFileSync(sf, 'utf8'); } catch {}
      if (!/SETUP_COMPLETED['"]?\s*:\s*true/i.test(cur)) {
        const c = { SEER_API_URL: sr.url.replace(/\/+$/, ''), SEER_TOKEN: sr.apiKey, SETUP_COMPLETED: false, TMDB_API_KEY: listKeys().tmdb || '',
          ...(px ? { SELECTED_SERVICE: 'plex', PLEX_API_URL: px.url.replace(/\/+$/, ''), PLEX_TOKEN: px.apiKey } : { SELECTED_SERVICE: 'jellyfin', JELLYFIN_API_URL: jf.url.replace(/\/+$/, ''), JELLYFIN_TOKEN: jf.apiKey }),
          ...(((db.settings || {}).outside || {}).seerr ? { SEER_EXTERNAL_URL: db.settings.outside.seerr } : {}) };
        fs.mkdirSync(path.dirname(sf), { recursive: true }); fs.writeFileSync(sf, JSON.stringify(c, null, 1) + '\n', { mode: 0o600 });
        st.suggestarr = { at: Date.now() }; save(); audit('GoatMediaStackarr', 'SuggestArr set up', 'Seerr and ' + (px ? 'Plex' : 'Jellyfin') + ' filled in');
        goatControl({ cmd: 'restart', engine: 'suggestarr' }).catch(() => {});
      } else { st.suggestarr = { at: Date.now(), yours: true }; save(); }
    } catch {}
    // Posterr: merged into the settings it made (or its own standard ones), once.
    const pf = path.join(GOAT_CONFIG, 'posterr', 'settings.json');
    if (extraOn('posterr') && !st.posterr && px) try {
      let cur = null; try { cur = JSON.parse(fs.readFileSync(pf, 'utf8')); } catch {}
      if (!cur) try { cur = { ...require(process.env.POSTERR_DEFAULTS || '/opt/posterr/consts.js') }; } catch {}
      if (cur && !cur.plexToken) {
        const u = new URL(px.url), pass = crypto.randomBytes(9).toString('base64url');
        Object.assign(cur, { plexIP: u.hostname, plexPort: u.port || (u.protocol === 'https:' ? '443' : '32400'), plexHTTPS: u.protocol === 'https:' ? 'true' : 'false', plexToken: px.apiKey, password: pass,
          ...(son ? { sonarrURL: son.url.replace(/\/+$/, ''), sonarrToken: son.apiKey } : {}), ...(rad ? { radarrURL: rad.url.replace(/\/+$/, ''), radarrToken: rad.apiKey } : {}) });
        fs.mkdirSync(path.dirname(pf), { recursive: true }); fs.writeFileSync(pf, JSON.stringify(cur, null, 2), { mode: 0o600 });
        st.posterr = { at: Date.now(), pass }; save(); audit('GoatMediaStackarr', 'Posterr set up', 'Plex' + (son ? ', Sonarr' : '') + (rad ? ', Radarr' : '') + ' filled in; its password is on the Stack page');
        goatControl({ cmd: 'restart', engine: 'posterr' }).catch(() => {});
      } else if (cur) { st.posterr = { at: Date.now(), yours: true }; save(); }
    } catch {}
  } finally { appsAutoBusy = false; }
}
// Which version of each app the image carries (written while it is built). Compared with the last one this server ran,
// so an update (the weekly rebuild, say) says what it changed: on the Stack page, in the bell, and to alert channels.
const GOAT_VERSIONS = process.env.GOAT_VERSIONS || '/opt/goat/versions.json';
const APP_NAME = { sonarr: 'Sonarr', radarr: 'Radarr', lidarr: 'Lidarr', prowlarr: 'Prowlarr', bazarr: 'Bazarr', qbittorrent: 'qBittorrent', sabnzbd: 'SABnzbd', jellyfin: 'Jellyfin', seerr: 'Seerr', tautulli: 'Tautulli', rutorrent: 'ruTorrent', rtorrent: 'rTorrent', deluge: 'Deluge',
  transmission: 'Transmission', nzbget: 'NZBGet', emby: 'Emby', kometa: 'Kometa', byparr: 'Byparr', wizarr: 'Wizarr', membarr: 'Membarr', tunarr: 'Tunarr', lingarr: 'Lingarr', suggestarr: 'SuggestArr', posterr: 'Posterr' };
const appVersions = () => (goatRead(GOAT_VERSIONS) || {}).apps || {};
function goatVersionCheck() {
  const now = appVersions(); if (!Object.keys(now).length) return;
  db.settings = db.settings || {}; const last = db.settings.appVersions;
  if (last && JSON.stringify(last) === JSON.stringify(now)) return;
  db.settings.appVersions = now;
  // The first start only remembers the versions; there is nothing to compare with yet.
  const changes = last ? Object.entries(now).filter(([k, v]) => last[k] && last[k] !== v).map(([k, v]) => ({ app: k, name: APP_NAME[k] || k, from: last[k], to: v })) : [];
  if (changes.length) {
    db.appUpdates = [{ at: Date.now(), changes }, ...(db.appUpdates || [])].slice(0, 20);
    afterUpdateStart({ apps: changes.map(c => ({ app: c.app, name: c.name, from: c.from, to: c.to })) });
    const text = changes.map(c => `${c.name} ${c.from} → ${c.to}`).join(', ');
    feed('@admins', 'update', 'Apps updated', text, 'stack');
    notify('appUpdates', 'GoatMediaStackarr: apps updated', `Updated in this container: ${text}.`).catch(() => {});
    audit('GoatMediaStackarr', 'Apps updated', text);
  }
  save();
}
setTimeout(goatVersionCheck, Number(process.env.GOAT_VERSION_CHECK_MS) || 20000).unref();

// ---------- After an update: did every app come back? ----------
// When the image (or an app in it) changed since the last start, every app that worked in the two days before is
// checked again ten minutes after the start. One that does not answer is shown on the Stack page, with a way back:
// restart it, use that app's previous version (app packs keep the one before the newest), or go back to the image
// before the update. Also sent to the alert channels ("A new version is out").
const IMAGE_REPO = process.env.GOAT_IMAGE || 'ghcr.io/bdlnaredi/goatmediastackarr';
const AFTER_MS = +process.env.GOAT_AFTER_UPDATE_MS || 600e3;
function updateSeen() {
  db.settings = db.settings || {}; const prev = db.settings.imageVersion;
  if (prev === VERSION) return;
  db.settings.imageVersion = VERSION;
  if (prev && VERSION !== 'dev') afterUpdateStart({ from: prev, to: VERSION });
  save();
}
function afterUpdateStart(o) {
  const was = db.services.filter(x => (uptime[x.id] || []).some(e => e.b < Date.now() - UPB && e.ok > 0)).map(x => x.id);
  const cur = db.lastUpdate && Date.now() - db.lastUpdate.at < 30 * 60e3 ? db.lastUpdate : null;
  db.lastUpdate = { at: cur ? cur.at : Date.now(), from: (cur && cur.from) || o.from || '', to: (cur && cur.to) || o.to || '', apps: o.apps || (cur && cur.apps) || [], was: cur ? cur.was : was, checked: 0, broken: [] };
}
function afterUpdateCheck() {
  const u = db.lastUpdate; if (!u || u.checked || Date.now() - u.at < AFTER_MS) return;
  u.checked = Date.now();
  u.broken = db.services.filter(x => u.was.includes(x.id) && health[x.id] && !health[x.id].ok).map(x => x.id);
  save();
  if (!u.broken.length) return;
  const names = u.broken.map(id => (db.services.find(x => x.id === id) || {}).name).filter(Boolean).join(', ');
  const what = u.from && u.from !== u.to ? `the update to ${u.to}` : 'the app update';
  feed('@admins', 'problem', `After ${what}: ${names} not working`, 'Open the Stack page to restart it or go back to the version before.', 'goat');
  notify('update', `After ${what}, ${names} ${u.broken.length > 1 ? 'are' : 'is'} not working`, `${names} worked before ${what} and does not answer now. On the Stack page you can restart it, use its previous version, or go back to ${u.from && u.from !== u.to ? u.from : 'the image before'}.`).catch(() => {});
}
setTimeout(updateSeen, 15000).unref();
// Screenshots and tests: an update that broke one app (GOAT_DEMO_AFTER=<app type>).
if (DEMO && process.env.GOAT_DEMO_AFTER) setTimeout(() => { const x = db.services.find(y => y.type === process.env.GOAT_DEMO_AFTER); if (!x) return;
  db.lastUpdate = { at: Date.now() - 20 * 60e3, from: '1.0.45.9', to: VERSION === 'dev' ? '1.0.46' : VERSION, apps: [], was: [x.id], checked: Date.now() - 5 * 60e3, broken: [x.id] }; health[x.id] = { ok: false, t: Date.now() }; }, 1000);


// ---------- App updates: for each app in the image, the newest release on GitHub and what it changed. The image is
// rebuilt every Monday with the newest of each, so updating the container brings them. Checked twice a day.
const APP_REPOS = { sonarr: 'Sonarr/Sonarr', radarr: 'Radarr/Radarr', lidarr: 'Lidarr/Lidarr', prowlarr: 'Prowlarr/Prowlarr', bazarr: 'morpheus65535/bazarr',
  sabnzbd: 'sabnzbd/sabnzbd', qbittorrent: 'userdocs/qbittorrent-nox-static', jellyfin: 'jellyfin/jellyfin', seerr: 'seerr-team/seerr', tautulli: 'Tautulli/Tautulli',
  rutorrent: 'Novik/ruTorrent', rtorrent: 'rakshasa/rtorrent', filebrowser: 'filebrowser/filebrowser', unpackerr: 'Unpackerr/unpackerr', autobrr: 'autobrr/autobrr',
  'cross-seed': 'cross-seed/cross-seed', flaresolverr: 'FlareSolverr/FlareSolverr', transmission: 'transmission/transmission', nzbget: 'nzbgetcom/nzbget',
  kometa: 'Kometa-Team/Kometa', wizarr: 'wizarrrr/wizarr', membarr: 'YouKyi/Membarr', tunarr: 'chrisbenincasa/tunarr', lingarr: 'lingarr-translate/lingarr', suggestarr: 'giuseppe99barchetta/SuggestArr', posterr: 'petersem/posterr' };
const APP_TITLES = { ...APP_NAME, filebrowser: 'File Browser', unpackerr: 'Unpackerr', autobrr: 'autobrr', 'cross-seed': 'cross-seed', flaresolverr: 'FlareSolverr' };
const cleanVer = v => String(v || '').trim().replace(/^(v|release-)/i, '').replace(/_v[0-9.]+$/, '');
// Every number counts (Sonarr has four: 4.0.11.2680); a version with fewer numbers is padded with zeros.
const verNewer = (a, b) => { const x = cleanVer(a).split(/[.\-+]/).map(n => parseInt(n, 10) || 0), y = cleanVer(b).split(/[.\-+]/).map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function appNewsCheck(force) {
  const have = appVersions(), c = db.appNews || (db.appNews = { at: 0, apps: {} });
  if (!force && Date.now() - c.at < 12 * 3600e3) return c;
  c.at = Date.now();
  const tok = process.env.GITHUB_TOKEN || (db.settings.suggest || {}).token || '', base = process.env.GITHUB_API || 'https://api.github.com';
  for (const [k, repo] of Object.entries(APP_REPOS)) {
    if (!have[k]) continue;
    try {
      const r = await fetch(`${base}/repos/${repo}/releases/latest`, { signal: AbortSignal.timeout(10000), headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'GoatMediaStackarr', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) } });
      if (r.status === 403 || r.status === 429) break;   // GitHub's limit for the hour: try again next time
      if (!r.ok) continue;
      const d = await r.json(); if (!d.tag_name) continue;
      c.apps[k] = { latest: cleanVer(d.tag_name), url: /^https:\/\/github\.com\//.test(d.html_url || '') ? d.html_url : `https://github.com/${repo}/releases`, at: d.published_at || '', notes: String(d.body || '').slice(0, 4000) };
    } catch {}
  }
  const newer = Object.entries(c.apps).filter(([k, x]) => have[k] && verNewer(x.latest, have[k]));
  const fresh = newer.filter(([k, x]) => (c.told || {})[k] !== x.latest);
  if (fresh.length) {
    c.told = { ...(c.told || {}), ...Object.fromEntries(fresh.map(([k, x]) => [k, x.latest])) };
    const text = fresh.map(([k, x]) => `${APP_TITLES[k] || k} ${x.latest} (you have ${cleanVer(have[k])})`).join(', ');
    feed('@admins', 'update', 'Newer app versions are out', text + '. The next Monday image brings them; update the container then.', 'stack');
    notify('appNews', 'Newer app versions are out', `Out now: ${text}. The image is rebuilt every Monday with them; update the container in Unraid's Docker tab afterwards.`, null, { apps: text }).catch(() => {});
  }
  save(); return c;
}
// ---------- Disk space forecast: free space of each disk Sonarr and Radarr see, once an hour, kept for three weeks.
// Languages a person can choose for the app's player (two-letter codes, with the three-letter ones media files use).
const PLAY_LANGS = { en: ['English', 'eng'], hi: ['Hindi', 'hin'], ta: ['Tamil', 'tam'], te: ['Telugu', 'tel'], ml: ['Malayalam', 'mal'], kn: ['Kannada', 'kan'], bn: ['Bengali', 'ben'],
  mr: ['Marathi', 'mar'], pa: ['Punjabi', 'pan'], gu: ['Gujarati', 'guj'], ur: ['Urdu', 'urd'], es: ['Spanish', 'spa'], fr: ['French', 'fre|fra'], de: ['German', 'ger|deu'], it: ['Italian', 'ita'],
  pt: ['Portuguese', 'por'], ru: ['Russian', 'rus'], ja: ['Japanese', 'jpn'], ko: ['Korean', 'kor'], zh: ['Chinese', 'chi|zho'], ar: ['Arabic', 'ara'], tr: ['Turkish', 'tur'] };
// The same language code on two tracks (Plex and Jellyfin both give ISO codes, mostly three letters).
const sameLang = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();
const langIs = (code, l) => { const x = String(l || '').toLowerCase(); return !!x && (x === code || PLAY_LANGS[code][1].split('|').includes(x) || x.startsWith(PLAY_LANGS[code][0].toLowerCase())); };
const DFC = require('./lib/diskfc'), STOR = require('./lib/storage'), MARKS = require('./lib/markers'), BED = require('./lib/bedtime'), SURP = require('./lib/surprise'), HIST = require('./lib/history'), REFRACT = require('./lib/refract'), RK = require('./lib/ratiokeeper'), GAPS = require('./lib/gaps'), LEAVE = require('./lib/leaving'), LIVE = require('./lib/livetv'), POWER = require('./lib/power'), ST = require('./lib/screentime'), FL = require('./lib/freeleech'), ENERGY = require('./lib/energy'), FEST = require('./lib/festivals'), ANI = require('./lib/anilist'), CATCH = require('./lib/catchup'), PIPE = require('./lib/pipeline');
const diskKey = d => d.path + '|' + d.total;
async function diskSampleTick() {
  const seen = {}, now = Date.now();
  for (const s of db.services.filter(x => ['sonarr', 'radarr'].includes(x.type) && x.url && x.apiKey)) {
    try {
      const l = await fetch(`${s.url.replace(/\/+$/, '')}/api/v3/diskspace`, { headers: { 'X-Api-Key': s.apiKey }, signal: AbortSignal.timeout(8000) }).then(r => r.ok ? r.json() : []);
      for (const d of Array.isArray(l) ? l : []) if (d.totalSpace > 5e9 && d.freeSpace >= 0) { const k = diskKey({ path: d.path, total: d.totalSpace }); if (!seen[k]) seen[k] = { path: d.path, total: d.totalSpace, free: d.freeSpace, name: d.label || DISK_NAMES[String(d.path).replace(/\/+$/, '') || '/'] || d.path }; }
    } catch {}
  }
  const h = db.diskHist || (db.diskHist = {}), gap = +process.env.DISK_SAMPLE_GAP_MS || 50 * 60000;
  for (const [k, v] of Object.entries(seen)) {
    const e = h[k] || (h[k] = { path: v.path, total: v.total, pts: [] }); e.name = v.name;
    const last = e.pts[e.pts.length - 1]; if (!last || now - last[0] >= gap) e.pts.push([now, v.free]);
    e.pts = e.pts.filter(x => now - x[0] < 21 * DFC.DAY);
  }
  for (const k of Object.keys(h)) { const l = h[k].pts; if (!seen[k] && (!l.length || now - l[l.length - 1][0] > 7 * DFC.DAY)) delete h[k]; }
  // A disk full within the days set under Alerts: admins hear, then not again for that disk for three days.
  const lim = (db.alerts || {}).fillDays ?? 14, told = db.diskTold || (db.diskTold = {});
  for (const [k, e] of Object.entries(h)) {
    const f = DFC.forecast(e.pts); if (!lim || f.days == null || f.days > lim || now - (told[k] || 0) < 3 * DFC.DAY) continue;
    told[k] = now; const gb = n => n >= 1e12 ? (n / 1e12).toFixed(1) + ' TB' : Math.round(n / 1e9) + ' GB', days = Math.max(1, Math.round(f.days));
    feed('@admins', 'problem', `${e.name} fills up in about ${days} days`, `${gb(f.free)} free, about ${gb(f.perDay)} more used each day.`, 'hl');
    notify('diskFill', `${e.name} fills up in about ${days} days`, `${e.name} (${e.path}) has ${gb(f.free)} free and about ${gb(f.perDay)} more is used each day, so it is full in about ${days} days.`, null, { disk: e.name, days, free: gb(f.free), per_day: gb(f.perDay) }).catch(() => {});
  }
  save();
}
const diskFc = d => { const e = (db.diskHist || {})[diskKey(d)]; return e ? { ...DFC.forecast(e.pts), daily: DFC.daily(e.pts).map(x => x[1]) } : null; };
const appNewsView = () => { const have = appVersions(), c = db.appNews || { apps: {} };
  return { checked: c.at || 0, built: (goatRead(GOAT_VERSIONS) || {}).built || '', apps: Object.keys(APP_REPOS).filter(k => have[k]).map(k => { const x = c.apps[k] || {};
    return { key: k, name: APP_TITLES[k] || k, installed: cleanVer(have[k]), latest: x.latest || '', newer: !!(x.latest && verNewer(x.latest, have[k])), url: x.url || `https://github.com/${APP_REPOS[k]}/releases`, published: x.at || '', notes: x.latest && verNewer(x.latest, have[k]) ? x.notes || '' : '' }; }) }; };
if (GOAT_MANAGED) setInterval(() => { goatSync(); goatOwnPlex(); wizarrAuto().catch(() => {}); appsAuto().catch(() => {}); }, Number(process.env.GOAT_SYNC_MS) || 15000).unref();
if (GOAT_MANAGED) setTimeout(() => goatLinks(), 20000).unref();
// Admins can open each built-in engine's own page at /engines/<name>/ (the "Advanced" pages), signed in through
// GoatMediaStackarr. The engines themselves listen only inside the container, so this is the only way in.
// Seerr has no setting for living under a sub-path, and Jellyfin has its own port, so they are not proxied.
const GOAT_PROXIED = ['sonarr', 'radarr', 'lidarr', 'prowlarr', 'bazarr', 'qbittorrent', 'sabnzbd', 'tautulli', 'filebrowser', 'autobrr', 'transmission', 'nzbget'];
const goatTarget = rawUrl => {
  const m = String(rawUrl || '').match(/^\/engines\/([a-z]+)(\/.*)?$/); if (!m || !GOAT_PROXIED.includes(m[1])) return null;
  // File Browser has no app entry of its own (nothing else talks to it): it is on when the container lists it.
  if (m[1] === 'filebrowser') return GOAT_MANAGED && ((goatRead(GOAT_MANAGED) || {}).extras || []).some(x => x.key === 'filebrowser')
    ? { key: 'filebrowser', name: 'File Browser', port: +process.env.GOAT_PORT_FILEBROWSER || 8095, path: '/engines/filebrowser' + (m[2] || '/'), bare: !m[2] } : null;
  // autobrr too: its page is served at /engines/autobrr when the container runs it.
  if (m[1] === 'autobrr') return GOAT_MANAGED && ((goatRead(GOAT_MANAGED) || {}).extras || []).some(x => x.key === 'autobrr')
    ? { key: 'autobrr', name: 'autobrr', port: +process.env.GOAT_PORT_AUTOBRR || 7474, path: '/engines/autobrr' + (m[2] || '/'), bare: !m[2] } : null;
  const s = db.services.find(x => x.managed === m[1]); if (!s) return null;
  let u; try { u = new URL(s.url); } catch { return null; }
  if (!['127.0.0.1', 'localhost'].includes(u.hostname)) return null;
  const base = u.pathname.replace(/\/+$/, ''), rest = m[2] || '/';
  return { key: m[1], name: s.name, port: +u.port || 80, path: base === '/engines/' + m[1] ? '/engines/' + m[1] + rest : (base + rest) || '/', bare: !m[2] };
};
const goatAdmin = req => {
  const token = ((req.headers.cookie || '').match(/sid=(\w+)/) || [])[1];
  const sess = token && sessions.get(th(token)), me = sess && db.users.find(u => u.id === sess.uid);
  return !!(me && me.role === 'admin');
};
// File Browser's share links work for anyone who has the link, like File Browser's own: the share page, its
// scripts and pictures, and the shared file or folder (by its random link name, and a password if one was set).
// Nothing else of File Browser is reachable without signing in as an admin.
const fbPublic = (req, t) => {
  if (t.key !== 'filebrowser' || !['GET', 'HEAD'].includes(req.method)) return false;
  const p = String(req.url).split('?')[0];
  let d; try { d = decodeURIComponent(p); } catch { return false; }
  if (/(^|\/)\.\.(\/|$)|\\|\0/.test(d)) return false;
  return /^\/engines\/filebrowser\/(share\/[A-Za-z0-9_-]{6,}(\/.*)?|static\/[\w./-]+|api\/public\/(share|dl)\/[A-Za-z0-9_-]{6,}(\/.*)?)$/.test(p);
};
// How often each File Browser share link was downloaded (File Browser does not count). A video played in the browser
// asks for many pieces, so only the first piece counts.
function fbCount(req) {
  const m = /^\/engines\/filebrowser\/api\/public\/dl\/([A-Za-z0-9_-]{6,})/.exec(String(req.url).split('?')[0]); if (!m) return;
  const rg = String(req.headers.range || ''); if (rg && !/^bytes=0-/.test(rg)) return;
  const h = db.settings.fbHits = db.settings.fbHits || {}, x = h[m[1]] = h[m[1]] || { n: 0, last: 0 };
  x.n++; x.last = Date.now();
  // Kept small (the 500 last used), and written at most once a minute: share links are open to anyone.
  const ks = Object.keys(h); if (ks.length > 500) ks.sort((a, b) => h[a].last - h[b].last).slice(0, ks.length - 500).forEach(k => delete h[k]);
  if (!fbSaveT) fbSaveT = setTimeout(() => { fbSaveT = null; save(); }, 60000);
}
let fbSaveT = null;
const FB_FILES = /^\/engines\/filebrowser\/api\/(raw|preview|public\/dl|subtitle)\//;
// File Browser's own API, signed in as its one user (it signs in without a password; it is only reachable from here).
let fbTok = null;
async function fbApi(pth, opt = {}) {
  const base = `http://127.0.0.1:${+process.env.GOAT_PORT_FILEBROWSER || 8095}/engines/filebrowser`;
  for (let i = 0; i < 2; i++) {
    if (!fbTok) { const r = await fetch(base + '/api/login', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`File Browser did not sign in (${r.status})`); fbTok = (await r.text()).trim(); }
    const r = await fetch(base + pth, { ...opt, headers: { 'X-Auth': fbTok, 'Content-Type': 'application/json', ...(opt.headers || {}) }, signal: AbortSignal.timeout(10000) });
    if (r.status === 401 && i === 0) { fbTok = null; continue; }
    if (!r.ok) throw new Error(`File Browser answered ${r.status}`);
    const t = await r.text(); try { return JSON.parse(t); } catch { return t; }
  }
}
const fbOn = () => !!GOAT_MANAGED && ((goatRead(GOAT_MANAGED) || {}).extras || []).some(x => x.key === 'filebrowser');
// Phone apps for Sonarr, Radarr and the others (nzb360, LunaSea, Ruddarr…) cannot sign in to GoatMediaStackarr, so a
// request that carries that app's own API key is let through: the app checks the same key itself.
const goatKeyOk = (req, t) => {
  const s = db.services.find(x => x.managed === t.key); if (!s || !s.apiKey || String(s.apiKey).length < 16) return false;
  let q; try { q = new URL(req.url, 'http://x').searchParams; } catch { return false; }
  const given = [req.headers['x-api-key'], q.get('apikey'), q.get('api_key'), q.get('access_token')].filter(Boolean).map(String);
  return given.some(k => k.length === String(s.apiKey).length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(String(s.apiKey))));
};
// Phone and desktop apps for qBittorrent (nzb360, qBitController, Arrmada360…) sign in with qBittorrent's own user
// name and password. qBittorrent lets everything from inside the container in without one, so the check is made here:
// the login made for you (Stack → Logins made for you) gives the app a session of its own, and only then are its
// calls passed on. Wrong passwords are limited per address. Each app session keeps the qBittorrent session it was
// given (qBittorrent keeps an uploaded .torrent file there between "read the file" and "add it"), in place of its own.
const qbOut = new Map(), qbFails = {};
const qbSid = req => { const c = String(req.headers.cookie || ''); const m = c.match(/(?:^|;\s*)(?:SID|QBT_SID_\d+)=([a-f0-9]{48})(?:;|$)/); return m && m[1]; };
async function qbOutside(req, res, t) {
  const p = String(req.url).split('?')[0], rest = p.slice('/engines/qbittorrent/api/v2/'.length), now = Date.now();
  const text = (code, body, h = {}) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=UTF-8', 'Cache-Control': 'no-store', ...h }); res.end(body); };
  for (const [k, v] of qbOut) if (v.exp < now) qbOut.delete(k);
  if (rest === 'auth/login') {
    if (req.method !== 'POST') return text(405, 'Method Not Allowed');
    const ip = ipOf(req), fl = qbFails[ip] || { n: 0, t: 0 }; if (now - fl.t > 600000) fl.n = 0;
    if (fl.n >= 8) return text(403, 'Your IP address has been banned after too many failed authentication attempts.');
    const raw = await new Promise(r => { let b = ''; req.on('data', d => { b += d; if (b.length > 65536) req.destroy(); }); req.on('end', () => r(b)); req.on('error', () => r('')); });
    let f = new URLSearchParams(String(req.url).split('?')[1] || '');
    if (/multipart\/form-data/i.test(req.headers['content-type'] || '')) {
      f = new URLSearchParams(); for (const m of raw.matchAll(/name="(username|password)"\r?\n\r?\n([^\r\n]*)/g)) f.set(m[1], m[2]);
    } else for (const [k, v] of new URLSearchParams(raw)) f.set(k, v);
    const sec = goatRead(path.join(GOAT_CONFIG, 'goat', 'secrets.json')) || {};
    if (!sec.qbitUser || !sec.qbitPass || !same(f.get('username'), sec.qbitUser) || !same(f.get('password'), sec.qbitPass)) {
      fl.n++; fl.t = now; qbFails[ip] = fl; return text(200, 'Fails.');
    }
    delete qbFails[ip];
    const tok = crypto.randomBytes(24).toString('hex'); qbOut.set(tok, { exp: now + 3600e3, qb: '' });
    return text(200, 'Ok.', { 'Set-Cookie': `SID=${tok}; HttpOnly; SameSite=Strict; path=/` });
  }
  const tok = qbSid(req);
  if (!tok || !qbOut.has(tok)) return text(403, 'Forbidden');
  if (rest === 'auth/logout') { qbOut.delete(tok); return text(200, ''); }
  const jar = qbOut.get(tok); jar.exp = now + 3600e3;
  return goatProxy(req, res, { ...t, qbJar: jar });
}
const goatHeaders = (req, t) => {
  const h = { ...req.headers, host: '127.0.0.1:' + t.port };
  delete h['x-forwarded-for']; delete h['x-forwarded-host']; delete h['x-forwarded-proto'];
  // A qBittorrent app's session is this server's, so it is swapped for the qBittorrent session that goes with it. The
  // qBittorrent page in your browser keeps its own session cookie: without it, every call would be a new session, and
  // a .torrent file uploaded on the page would be forgotten before it is added.
  h.cookie = String(h.cookie || '').split(/;\s*/).filter(c => c && !/^sid=/.test(c) && !(t.qbJar && /^(SID|QBT_SID_\d+)=/.test(c))).concat(t.qbJar && t.qbJar.qb ? [t.qbJar.qb] : []).join('; '); if (!h.cookie) delete h.cookie;
  // Tautulli has a password of its own (it insists on one since 2.19). An admin opening it is signed in with it.
  if (t.key === 'tautulli' && goatAdmin(req)) { const a = tautulliAuth(); if (a) h.authorization = a; }
  return h;
};
// The sign-in for the built-in Tautulli, read from its own settings (whatever is stored there is what it checks).
let tautAuthCache = { at: 0, v: '' };
const tautulliAuth = () => {
  if (Date.now() - tautAuthCache.at < 30000) return tautAuthCache.v;
  let v = '';
  try {
    const x = fs.readFileSync(path.join(GOAT_CONFIG, 'tautulli', 'config.ini'), 'utf8'), g = x.split(/^\[/m).find(b => b.startsWith('General]')) || '';
    const get = k => ((g.match(new RegExp(`^${k}\\s*=\\s*(.*)$`, 'm')) || [])[1] || '').trim().replace(/^"(.*)"$/, '$1');
    if (get('http_basic_auth') === '1' && get('http_password')) v = 'Basic ' + Buffer.from(`${get('http_username')}:${get('http_password')}`).toString('base64');
  } catch {}
  tautAuthCache = { at: Date.now(), v }; return v;
};
const goatLocal = (loc, port) => { try { const u = new URL(String(loc)); return ['127.0.0.1', 'localhost', '0.0.0.0', '[::1]'].includes(u.hostname) && (+u.port || (u.protocol === 'https:' ? 443 : 80)) === +port ? u.pathname + u.search + u.hash : String(loc); } catch { return String(loc); } };
const goatProxy = (req, res, t) => {
  for (const k of ['Content-Security-Policy', 'X-Frame-Options', 'Permissions-Policy']) res.removeHeader(k);
  const up = http.request({ host: '127.0.0.1', port: t.port, method: req.method, path: t.path, headers: goatHeaders(req, t) }, r => {
    // An app that redirects with its full inside address (Tautulli sends http://127.0.0.1:8181/engines/tautulli/home)
    // would send the browser to 127.0.0.1. The address part is dropped, so the browser stays on this server's address.
    const h = { ...r.headers };
    if (h.location) h.location = goatLocal(h.location, t.port);
    if (t.qbJar && h['set-cookie']) {
      for (const c of [].concat(h['set-cookie'])) { const m = /^(QBT_SID_\d+=[^;]*)/.exec(c); if (m) t.qbJar.qb = m[1]; }
      h['set-cookie'] = [].concat(h['set-cookie']).filter(c => !/^QBT_SID_\d+=/.test(c)); if (!h['set-cookie'].length) delete h['set-cookie'];
    }
    // Files File Browser hands out (downloads, previews, share links) come from this site's own address. A web page or
    // picture with scripts in it (from a torrent, say) must not run as this site, so they are opened sandboxed: they
    // show, but run nothing and reach nothing of GoatMediaStackarr.
    if (t.key === 'filebrowser' && FB_FILES.test(String(req.url).split('?')[0])) { h['content-security-policy'] = "sandbox; default-src 'none'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'unsafe-inline'"; h['x-content-type-options'] = 'nosniff'; }
    if (t.key === 'filebrowser' && req.method === 'GET' && (r.statusCode === 200 || r.statusCode === 206)) fbCount(req);
    res.writeHead(r.statusCode, h); r.pipe(res);
  });
  up.on('error', () => { if (!res.headersSent) { res.writeHead(502, { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '10' }); res.end(`<!doctype html><meta http-equiv="refresh" content="10"><title>${t.name}</title><p style="font:16px system-ui;margin:2rem">${t.name} is starting or restarting. This page tries again every 10 seconds.</p>`); } else res.destroy(); });
  req.pipe(up);
};

// Checks that a service answers with the details you saved.
async function test(s) {
  const u = s.url.replace(/\/+$/, ''), t = { signal: AbortSignal.timeout(8000) };
  if (tclients.TYPES.includes(s.type)) { await tclients.clientFor(s).test(); return true; }
  if (s.type === 'qbittorrent') {
    const r = await fetch(u + '/api/v2/auth/login', { ...t, method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: u },
      body: new URLSearchParams({ username: s.user || '', password: s.pass || '' }) });
    return r.ok && !!(r.headers.get('set-cookie') || '');
  }
  if (s.type === 'unraid') {
    const r = await fetch(u + '/graphql', { ...t, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': s.apiKey || '' },
      body: JSON.stringify({ query: '{ online }' }) });
    return r.ok;
  }
  if (s.type === 'jackett')
    return (await fetch(u + '/api/v2.0/indexers/all/results/torznab/api?t=caps&apikey=' + encodeURIComponent(s.apiKey || ''), t)).ok;
  if (isJF(s)) return (await fetch(u + (s.apiKey ? '/System/Info' : '/System/Info/Public'), { ...t, headers: { 'X-Emby-Token': s.apiKey || '' } })).ok;
  if (s.type === 'plex') return (await fetch(u + '/library/sections', { ...t, headers: { 'X-Plex-Token': s.apiKey || '' } })).ok;
  if (s.type === 'nzbget') { await require('./lib/nzbget').nzbget(s).test(); return true; }
  if (s.type === 'audiobookshelf') return (await fetch(u + '/api/libraries', { ...t, headers: { Authorization: 'Bearer ' + (s.apiKey || '') } })).ok;
  if (s.type === 'wizarr') return (await fetch(u + '/api/status', { ...t, headers: { 'X-API-Key': s.apiKey || '' } })).ok;
  if (s.type === 'sabnzbd') { const r = await fetch(`${u}/api?mode=version&output=json&apikey=${encodeURIComponent(s.apiKey || '')}`, t); return r.ok && !!((await r.json().catch(() => ({}))).version); }
  if (s.type === 'tautulli') { const r = await fetch(`${u}/api/v2?apikey=${encodeURIComponent(s.apiKey || '')}&cmd=arnold`, t); return r.ok && ((await r.json().catch(() => ({}))).response || {}).result === 'success'; }
  if (s.type === 'bazarr') return (await fetch(u + '/api/system/status', { ...t, headers: { 'X-API-KEY': s.apiKey || '' } })).ok;
  // Seerr's /api/v1/status asks GitHub for its newest version every time, so a slow or failing name lookup (the
  // "EAI_AGAIN api.github.com" in Seerr's log) made it look offline for a moment. Who-am-I answers from Seerr itself.
  if (s.type === 'seerr') { const r = await fetch(u + '/api/v1/auth/me', { ...t, headers: { 'X-Api-Key': s.apiKey || '' } }); if (r.status !== 404) return r.ok; return (await fetch(u + '/api/v1/settings/public', t)).ok; }
  const p = { sonarr: '/api/v3/system/status', radarr: '/api/v3/system/status', lidarr: '/api/v1/system/status', readarr: '/api/v1/system/status',
    prowlarr: '/api/v1/system/status', seerr: '/api/v1/status' }[s.type];
  return (await fetch(u + p, { ...t, headers: { 'X-Api-Key': s.apiKey || '' } })).ok;
}

const readBody = req => new Promise(ok => {
  let b = ''; req.on('data', c => { b += c; if (b.length > 12e6) req.destroy(); });
  req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } });
});
const send = (res, code, obj, headers = {}) => {
  if (res.headersSent) return;
  res.writeHead(code, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', ...headers });
  res.end(JSON.stringify(obj));
};
const login = (res, user, via) => {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(th(token), { uid: user.id, at: Date.now(), seen: Date.now(), ...(via ? { via } : {}), ...res.info }); saveSess();
  send(res, 200, { user: pubUser(user) }, { 'Set-Cookie': `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${res.secure ? '; Secure' : ''}` });
};

    const gql = async (s, query, ms = 10000) => {
      const x = await fetch(s.url.replace(/\/+$/, '') + '/graphql', { method: 'POST', signal: AbortSignal.timeout(ms),
        headers: { 'Content-Type': 'application/json', 'x-api-key': s.apiKey }, body: JSON.stringify({ query }) });
      const d = await x.json().catch(() => ({}));
      if (!x.ok || d.errors) throw new Error((d.errors && d.errors[0].message) || 'Unraid returned ' + x.status);
      return d.data;
    };
    const qb = async (s, path, form) => {
      const u = s.url.replace(/\/+$/, ''), F = { 'Content-Type': 'application/x-www-form-urlencoded', Referer: u };
      for (let i = 0; i < 2; i++) {
        if (!qbCookie[s.id]) {
          const x = await fetch(u + '/api/v2/auth/login', { method: 'POST', signal: AbortSignal.timeout(8000), headers: F,
            body: new URLSearchParams({ username: s.user || '', password: s.pass || '' }) });
          qbCookie[s.id] = (x.headers.get('set-cookie') || '').split(';')[0];
          if (!qbCookie[s.id]) throw new Error('qBittorrent sign-in failed');
        }
        const x = await fetch(u + path, { method: form ? 'POST' : 'GET', signal: AbortSignal.timeout(10000),
          headers: { ...F, Cookie: qbCookie[s.id] }, body: form ? new URLSearchParams(form) : undefined });
        if (x.status === 403) { delete qbCookie[s.id]; continue; }
        if (x.status === 404) throw Object.assign(new Error('Not supported'), { nf: true });
        const t = await x.text(); if (!x.ok) throw new Error(t || 'qBittorrent returned ' + x.status);
        try { return JSON.parse(t); } catch { return t; }
      }
      throw new Error('qBittorrent refused the request');
    };

const tickets = new Map(), pending2fa = new Map(), fails2 = {}, failsPub = {}, failsInv = {}, pubCache = {}, qbListCache = {}, grabCache = new Map(), vpnCache = {}, mon = { idle: {}, up: {}, done: {}, seeded: {}, disk: {}, vpn: {}, share: {}, reqT: 0, n: 0, busy: false };
let homeIp = { v: '', t: 0 };
const cut = (v, n = 200) => String(v == null ? '' : v).slice(0, n);

// ---- Live data: one shared snapshot, pushed to every open dashboard over server-sent events ----
const pad2 = n => String(n || 0).padStart(2, '0');
function plexMap(x) {
  const ep = x.type === 'episode', md = (x.Media || [])[0] || {}, ts = x.TranscodeSession, ss = x.Session || {}, pl = x.Player || {};
  const dec = ts ? (ts.videoDecision === 'transcode' || ts.audioDecision === 'transcode' ? 'transcode' : 'stream') : 'direct';
  const rs = String(md.videoResolution || ''), res = /^\d+$/.test(rs) ? rs + 'p' : rs.toUpperCase();
  // The picture height that reaches the screen: the converted one when Plex converts the video.
  const outH = ts && ts.videoDecision === 'transcode' && +ts.height ? +ts.height : +md.height || (/^\d+$/.test(rs) ? +rs : rs.toLowerCase() === '4k' ? 2160 : 0);
  return { id: ss.id || '', sid: ss.id || '', user: (x.User || {}).title || '', userId: String((x.User || {}).id || ''), outH, player: pl.title || '', device: pl.product || pl.platform || '', state: pl.state || '',
    title: ep ? x.grandparentTitle : x.title, sub: ep ? `S${pad2(x.parentIndex)}E${pad2(x.index)} ${x.title}` : String(x.year || ''), kind: ep ? 'episode' : x.type === 'track' ? 'track' : 'movie',
    progress: x.duration ? Math.min(1, (x.viewOffset || 0) / x.duration) : 0, offset: x.viewOffset || 0, duration: x.duration || 0,
    thumb: x.grandparentThumb || x.parentThumb || x.thumb || '', decision: dec, res, kbps: +ss.bandwidth || 0, where: ss.location || '', why: plexWhy(ts, md) };
}
// Why Plex is converting the video or sound, in words ("video HEVC → H264, by the graphics chip").
function plexWhy(ts, md) {
  if (!ts) return '';
  const up = v => String(v || '').toUpperCase(), parts = [];
  if (ts.videoDecision === 'transcode') parts.push(`video ${up(ts.sourceVideoCodec || md.videoCodec)} → ${up(ts.videoCodec)}`.replace(/^video\s+→/, 'video →'));
  if (ts.audioDecision === 'transcode') parts.push(`sound ${up(ts.sourceAudioCodec || md.audioCodec)} → ${up(ts.audioCodec)}`);
  if (ts.subtitleDecision === 'burn') parts.push('subtitles burned in');
  if (ts.videoDecision === 'transcode') parts.push(ts.transcodeHwFullPipeline || ts.transcodeHwEncoding ? 'by the graphics chip' : 'by the processor (slow)');
  if (ts.throttled) parts.push('ahead, resting');
  return parts.join(', ');
}
// Jellyfin (and Emby) report sessions in their own shape; this turns one into the same shape Plex sessions use, so every page treats them alike.
const jfTicks = t => Math.round((+t || 0) / 1e4);
function jfMap(x) {
  const n = x.NowPlayingItem, ps = x.PlayState || {}, ti = x.TranscodingInfo, ep = n.Type === 'Episode', dur = jfTicks(n.RunTimeTicks), off = jfTicks(ps.PositionTicks);
  const h = (ti && ti.Height) || ((n.MediaStreams || []).find(m => m.Type === 'Video') || {}).Height || 0, res = h >= 2000 ? '4K' : h >= 1000 ? '1080p' : h >= 700 ? '720p' : h ? 'SD' : '';
  return { id: x.Id, sid: x.Id, user: cut(x.UserName, 60), player: cut(x.DeviceName, 60), device: cut(x.Client, 60), state: ps.IsPaused ? 'paused' : 'playing',
    title: cut(ep ? n.SeriesName : n.Name, 120), sub: ep ? `S${pad2(n.ParentIndexNumber)}E${pad2(n.IndexNumber)} ${cut(n.Name, 100)}` : String(n.ProductionYear || ''),
    kind: ep ? 'episode' : n.Type === 'Audio' ? 'track' : 'movie', progress: dur ? Math.min(1, off / dur) : 0, offset: off, duration: dur, thumb: (ep && n.SeriesId) || n.Id || '',
    decision: ps.PlayMethod === 'Transcode' ? 'transcode' : ps.PlayMethod === 'DirectStream' ? 'stream' : 'direct', res,
    kbps: Math.round(((ti && ti.Bitrate) || n.Bitrate || 0) / 1000), where: x.RemoteEndPoint && !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|::1|fe80|fd)/i.test(x.RemoteEndPoint) ? 'wan' : 'lan',
    why: ps.PlayMethod === 'Transcode' && ti ? jfWhy(ti) : '' };
}
// Jellyfin's reasons for converting, in words.
const JF_WHY = { ContainerNotSupported: 'the file type', VideoCodecNotSupported: 'the video format', AudioCodecNotSupported: 'the sound format', SubtitleCodecNotSupported: 'the subtitles',
  ContainerBitrateExceedsLimit: 'too big for the connection', VideoBitrateNotSupported: 'too big for the connection', AudioChannelsNotSupported: 'the sound channels', VideoResolutionNotSupported: 'the resolution',
  VideoLevelNotSupported: 'the video level', VideoProfileNotSupported: 'the video profile', VideoRangeTypeNotSupported: 'HDR', AudioBitrateNotSupported: 'the sound bitrate', DirectPlayError: 'direct play failed' };
function jfWhy(ti) {
  const r = [...new Set((ti.TranscodeReasons || []).map(k => JF_WHY[k] || k))];
  const parts = [r.length ? 'because of ' + r.join(', ') : '', ti.IsVideoDirect === false && ti.VideoCodec ? `video → ${String(ti.VideoCodec).toUpperCase()}` : '', ti.IsAudioDirect === false && ti.AudioCodec ? `sound → ${String(ti.AudioCodec).toUpperCase()}` : '',
    ti.HardwareAccelerationType ? 'by the graphics chip' : ti.IsVideoDirect === false ? 'by the processor (slow)' : ''];
  return parts.filter(Boolean).join(', ');
}
const jfGet = async (s, pth, opt = {}) => {
  const x = await fetch(s.url.replace(/\/+$/, '') + pth, { signal: AbortSignal.timeout(8000), ...opt, headers: { 'X-Emby-Token': s.apiKey || '', Accept: 'application/json', ...(opt.headers || {}) } });
  if (!x.ok) throw new Error((s.type === 'emby' ? 'Emby' : 'Jellyfin') + ' returned ' + x.status); return x;
};
// Emby answers like Jellyfin (Jellyfin began as a copy of it), so it goes through the same code.
const isJF = s => !!s && (s.type === 'jellyfin' || s.type === 'emby');
const jfSessions = async s => ((await (await jfGet(s, '/Sessions')).json()) || []).filter(x => x && x.NowPlayingItem).map(jfMap);
const isMS = s => s.type === 'plex' || isJF(s);
const mediaSessions = s => isJF(s) ? jfSessions(s) : plexSessions(s);
const plexSessions = async s => (((await plexGet(s, '/status/sessions')).MediaContainer || {}).Metadata || []).map(plexMap);
// SABnzbd, or NZBGet answering the same way (lib/nzbget.js).
const isSab = s => !!s && (s.type === 'sabnzbd' || s.type === 'nzbget');
const sabGet = async (s, q) => {
  if (s.type === 'nzbget') return require('./lib/nzbget').nzbget(s).sab(q);
  const x = await fetch(`${s.url.replace(/\/+$/, '')}/api?output=json&apikey=${encodeURIComponent(s.apiKey)}&${q}`, { signal: AbortSignal.timeout(8000) });
  if (!x.ok) throw new Error('SABnzbd returned ' + x.status); return x.json();
};
const live = { snap: null, busy: false, timer: null, hist: {}, arr: {}, okAt: {}, run: {}, cur: { qb: {}, unraid: {}, plex: {}, sab: {} } }, liveClients = new Set(), HISTN = 120, DL_STATES = /^(downloading|forcedDL|metaDL|forcedMetaDL)$/;
const quick = (pr, ms = 3500) => Promise.race([pr, new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms))]);
// CPU per thread, memory and swap in real amounts. Older Unraid versions may not offer them, so the plain percentages are the fallback.
const urx = {}, num = v => { const x = +v; return Number.isFinite(x) ? x : 0; };
/** A container's web page from its Unraid "WebUI" label (http://[IP]:[PORT:8989]/): [IP] is the server, and the port is
 *  the one the container's port is published on. Empty when it has none, or it is not a plain web address. */
function unraidWebUi(c, host) {
  let l = c.labels; if (typeof l === 'string') { try { l = JSON.parse(l); } catch { l = null; } }
  const t = String((l && typeof l === 'object' && l['net.unraid.docker.webui']) || '').trim();
  if (!t || !host) return '';
  const ports = Array.isArray(c.ports) ? c.ports : [];
  const v = t.replace(/\[IP\]/gi, host.includes(':') ? `[${host}]` : host).replace(/\[PORT:(\d{1,5})\]/gi, (_, n) => {
    const m = ports.find(x => +x.privatePort === +n && +x.publicPort > 0); return String(m ? +m.publicPort : +n);
  });
  try { const u = new URL(v); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href.slice(0, 400) : ''; } catch { return ''; }
}
async function unraidMetrics(s) {
  const f = urx[s.id];
  if (!f || f.ok || Date.now() - f.t > 3e5) {
    try {
      const m = (await quick(gql(s, '{ metrics { cpu { percentTotal cpus { percentIdle percentUser percentSystem } } memory { percentTotal total used free available swapTotal swapUsed } } }'))).metrics;
      urx[s.id] = { ok: true, t: Date.now() };
      return { cpu: num(m.cpu.percentTotal), mem: num(m.memory.percentTotal),
        cores: (m.cpu.cpus || []).slice(0, 256).map(c => c.percentIdle != null ? Math.max(0, Math.min(100, 100 - num(c.percentIdle))) : Math.min(100, num(c.percentUser) + num(c.percentSystem))),
        memTotal: num(m.memory.total), memUsed: num(m.memory.used), memFree: num(m.memory.free), memAvail: num(m.memory.available), swapTotal: num(m.memory.swapTotal), swapUsed: num(m.memory.swapUsed) };
    } catch (e) { if (/field|cannot query|unknown|validation|400/i.test(e.message)) urx[s.id] = { ok: false, t: Date.now() }; else throw e; }
  }
  const d = await quick(gql(s, '{ metrics { cpu { percentTotal } memory { percentTotal } } }'));
  return { cpu: num(d.metrics.cpu.percentTotal), mem: num(d.metrics.memory.percentTotal) };
}
// Every app is polled on its own, so a slow one never holds the others back; the snapshot is just whatever each one last answered.
async function liveSvc(s, slot) {
  const cur = live.cur;
  try {
      if (s.type === 'qbittorrent') {
        const [ti, l] = await quick(Promise.all([qb(s, '/api/v2/transfer/info'), qb(s, '/api/v2/torrents/info?filter=downloading')]));
        const h = live.hist[s.id] || (live.hist[s.id] = { dl: [], ul: [] });
        h.dl.push(ti.dl_info_speed || 0); h.ul.push(ti.up_info_speed || 0); if (h.dl.length > HISTN) { h.dl.shift(); h.ul.shift(); }
        const act = (Array.isArray(l) ? l : []).filter(x => DL_STATES.test(x.state));
        cur.qb[s.id] = { dl: ti.dl_info_speed || 0, ul: ti.up_info_speed || 0, active: act.length, conn: ti.connection_status || '',
          top: act.sort((a, b) => b.dlspeed - a.dlspeed).slice(0, 6).map(x => ({ hash: x.hash, name: x.name, progress: x.progress, speed: x.dlspeed, eta: x.eta, size: x.size })) };
      } else if (s.type === 'unraid') {
        const o = await unraidMetrics(s);
        let a = live.arr[s.id];
        if (!a || Date.now() - a.t > 30000) { a = live.arr[s.id] = { t: Date.now() }; try { const k = (await quick(gql(s, '{ array { capacity { kilobytes { used total } } } }'))).array.capacity.kilobytes; a.used = +k.used * 1024; a.total = +k.total * 1024; } catch {} }
        if (a.total) { o.used = a.used; o.total = a.total; }
        cur.unraid[s.id] = o;
      } else if (isMS(s)) cur.plex[s.id] = await quick(mediaSessions(s));
      else {
        const d = (await quick(sabGet(s, 'mode=queue&limit=5'))).queue || {};
        cur.sab[s.id] = { speed: (+d.kbpersec || 0) * 1024, paused: !!d.paused, slots: +d.noofslots_total || +d.noofslots || 0, left: d.sizeleft || '', timeleft: d.timeleft || '',
          jobs: (d.slots || []).slice(0, 4).map(j => ({ name: j.filename, pct: +j.percentage || 0 })) };
      }
      live.okAt[s.id] = Date.now();
  } catch { if (Date.now() - (live.okAt[s.id] || 0) > 15000) delete cur[slot][s.id]; }
}
async function liveBuild() {
  const jobs = [];
  for (const s of db.services) {
    const slot = { qbittorrent: 'qb', unraid: 'unraid', plex: 'plex', jellyfin: 'plex', emby: 'plex', sabnzbd: 'sab', nzbget: 'sab' }[s.type]; if (!slot) continue;
    if (!live.run[s.id]) jobs.push(live.run[s.id] = liveSvc(s, slot).finally(() => { delete live.run[s.id]; }));
  }
  if (jobs.length) await Promise.race([Promise.all(jobs), new Promise(r => setTimeout(r, 800))]);
  const out = { t: Date.now(), qb: { ...live.cur.qb }, unraid: { ...live.cur.unraid }, plex: { ...live.cur.plex }, sab: { ...live.cur.sab }, health: {} };
  for (const s of db.services) if (health[s.id]) out.health[s.id] = health[s.id].ok;
  return out;
}
// A profile that signs in with Plex only ever sees its own viewing: its own streams and its own history.
const ownNames = u => u && u.role !== 'admin' && u.plex ? [u.plex.name, u.plexName].filter(Boolean).map(x => String(x).trim().toLowerCase()) : null;
const mineOnly = (u, l) => { const n = ownNames(u); return n ? (Array.isArray(l) ? l : []).filter(x => n.includes(String(x.user || '').trim().toLowerCase())) : l; };
// Apps that list the whole library: a Plex profile with a library hidden from it never gets them.
const LIBAPPS = ['sonarr', 'radarr', 'lidarr', 'readarr', 'qbittorrent', 'sabnzbd', 'bazarr', 'prowlarr', 'jackett'];
const libLimited = u => !!ownNames(u) && !(u.plexLibs && u.plexLibs.all && u.plexLibs.all.length && u.plexLibs.all.every(k => (u.plexLibs.mine || []).includes(k)));
const svcOk = (u, s) => u.role === 'admin' || ((u.access || []).includes(s.id) && !(libLimited(u) && LIBAPPS.includes(s.type)));
// "Recently added": everything from the last 7 days, or the newest 10 when there is less than that (never more than 40).
const pickRecent = (l, at) => { const t = x => +at(x) || 0, srt = [...l].sort((a, b) => t(b) - t(a)), wk = srt.filter(x => t(x) >= Date.now() - 7 * 864e5); return wk.length >= 10 ? wk.slice(0, 40) : srt.slice(0, 10); };
// Pictures a Plex profile may load: only those belonging to things it was shown.
const imgOk = new Map();
const grant = (u, svc, paths) => { if (!ownNames(u)) return; const k = u.id + '|' + svc; let e = imgOk.get(k); if (!e) { if (imgOk.size > 400) imgOk.delete(imgOk.keys().next().value); e = new Set(); imgOk.set(k, e); }
  for (const p of paths) if (p) { if (e.size > 600) e.delete(e.values().next().value); e.add(String(p)); } };
const mayImg = (u, svc, p) => !ownNames(u) || (imgOk.get(u.id + '|' + svc) || new Set()).has(p);
// ---------- Kids profiles: only titles rated for their age. A rating is turned into the youngest age it is meant
// for, across the usual systems (US films and TV, UK, India, Germany, and plain ages like "12" or "16+").
const RATING_AGE = { g: 0, 'tv-y': 0, 'tv-g': 0, u: 0, 'tv-y7': 7, 'tv-y7-fv': 7, pg: 7, 'tv-pg': 7, 'pg-13': 13, 'tv-14': 14, r: 17, 'nc-17': 18, 'tv-ma': 17, x: 18, nr: 99, unrated: 99,
  '12a': 12, ua: 12, 'u/a': 12, 'ua 7+': 7, 'ua 13+': 13, 'ua 16+': 16, a: 18, s: 18, fsk0: 0, 'fsk 0': 0, 'fsk 6': 6, 'fsk 12': 12, 'fsk 16': 16, 'fsk 18': 18, l: 0, al: 0, tp: 0, e: 0 };
const ratingAge = r => {
  // India's CBFC writes them many ways: "UA 13+", "U/A 13+", "UA13", "UA (13+)", "India: U".
  const v = String(r || '').trim().toLowerCase().replace(/^(us|gb|in|india|de|uk)[:/ -]+/, '').replace(/[()]/g, '').replace(/^u\s*\/?\s*a\s*(\d)/, 'ua $1').replace(/\s*\+$/, '+').replace(/\s+/g, ' ').trim(); if (!v) return null;
  if (v in RATING_AGE) return RATING_AGE[v];
  const n = v.match(/(\d{1,2})\s*\+?$/) || v.match(/^(\d{1,2})/); return n ? Math.min(99, +n[1]) : null;
};
// A kids profile sees a title only when its rating is known and meant for their age.
const kidsOk = (u, rating) => { if (!u || !u.kids) return true; const a = ratingAge(rating); return a != null && a <= (u.kids.age ?? 7); };
// Things you do not want a Plex profile to see inside a library: by genre, by label or collection (tag), or by content rating.
const hideList = v => [...new Set((Array.isArray(v) ? v : String(v || '').split(',')).map(x => cut(String(x).trim(), 40)).filter(Boolean))].slice(0, 30);
const cleanHide = h => ({ genre: hideList((h || {}).genre), label: hideList((h || {}).label), rating: hideList((h || {}).rating) });
const lc = a => (a || []).map(x => String(x).toLowerCase());
// "Plex only": everyone but admins signs in with Plex (their password and passkeys no longer work).
const plexOnly = () => { const c = db.settings.plexLogin || {}; return !!(c.on && c.only && db.services.some(x => x.type === 'plex')); };
const PLEX_ONLY_MSG = 'Sign in with Plex: on this server, only admins sign in with a name and password.';
const hideRules = u => { const g = (db.settings.plexLogin || {}).hide || {}, p = u.hide || {}, m = k => [...new Set([...lc(g[k]), ...lc(p[k])])]; return { genre: m('genre'), label: m('label'), rating: m('rating') }; };
const plexMetaCache = new Map();
async function plexTags(s, key) {
  const ck = s.id + ':' + key, hit = plexMetaCache.get(ck); if (hit && Date.now() - hit.at < 600000) return hit.t;
  const md = (((await plexGet(s, '/library/metadata/' + encodeURIComponent(key))).MediaContainer || {}).Metadata || [])[0] || {}, tg = l => lc((l || []).map(x => x.tag));
  const t = { genres: tg(md.Genre), tags: [...tg(md.Label), ...tg(md.Collection)], rating: String(md.contentRating || '').toLowerCase() };
  if (plexMetaCache.size > 2000) plexMetaCache.delete(plexMetaCache.keys().next().value); plexMetaCache.set(ck, { at: Date.now(), t }); return t;
}
const ratingIn = (r, list) => !!r && (list.includes(r) || list.includes(r.split('/').pop()));
function isHidden(u, t) {
  if (u.kids && !kidsOk(u, t.rating)) return true;
  const r = hideRules(u);
  if (t.genres.some(x => r.genre.includes(x)) || t.tags.some(x => r.label.includes(x)) || ratingIn(t.rating, r.rating)) return true;
  const x = u.plexRules; if (!x) return false;
  const L = k => lc(x[k]);
  if (L('label!').some(v => t.tags.includes(v)) || ratingIn(t.rating, L('contentRating!'))) return true;
  if (L('label').length && !L('label').some(v => t.tags.includes(v))) return true;
  if (L('contentRating').length && !ratingIn(t.rating, L('contentRating'))) return true;
  return false;
}
// ---------- Watch stats for people who are not admins: only the Plex libraries they can open (null = all of them,
// [] = none), and never a title their hide rules, Plex's own label and rating limits or a kids profile keep from them.
const statSections = u => {
  if (!u || u.role === 'admin') return null;
  const L = u.plexLibs; if (L && Array.isArray(L.all) && L.all.length) return (L.mine || []).filter(k => L.all.includes(k));
  const px = db.services.filter(x => x.type === 'plex'); return !px.length || px.some(x => svcOk(u, x)) ? null : [];
};
const tautKey = x => String((x && (x.media_type === 'episode' ? x.grandparent_rating_key || x.rating_key : x.rating_key || x.grandparent_rating_key)) || '');
const statsLimited = u => { if (!u || u.role === 'admin') return false; const r = hideRules(u); return !!(u.kids || r.genre.length || r.label.length || r.rating.length || u.plexRules); };
// Keeps the rows of l whose title u may see (key(x) is its Plex rating key). Each title is looked up in Plex once.
// own: their own viewing, which is not narrowed to libraries (they did watch it), only to what they may see.
async function statsVisible(u, l, key = tautKey, own = false) {
  const secs = own ? null : statSections(u); if (secs) l = l.filter(x => x.section_id == null || x.section_id === '' || secs.includes(String(x.section_id)));
  if (!statsLimited(u)) return l;
  const px = db.services.find(x => x.type === 'plex'); if (!px) return u.kids ? [] : l;
  const keys = [...new Set(l.map(key).filter(Boolean))], hide = new Set();
  for (let i = 0; i < keys.length; i += 8) await Promise.all(keys.slice(i, i + 8).map(async k => { try { if (isHidden(u, await plexTags(px, k))) hide.add(k); } catch { if (u.kids) hide.add(k); } }));
  return l.filter(x => { const k = key(x); return k ? !hide.has(k) : !u.kids; });
}
// The restrictions the server owner set on this person inside Plex itself (labels and content ratings), read from plex.tv.
async function plexRestrict(s, pid, pname) {
  try {
    const x = await fetch(PLEXTV() + '/api/users', { signal: AbortSignal.timeout(8000), headers: { 'X-Plex-Token': s.apiKey || '', Accept: 'application/xml' } }); if (!x.ok) return null;
    const xml = await x.text(), un = (v) => String(v || '').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    for (const m of xml.matchAll(/<User\b[^>]*>/g)) {
      const at = n => { const v = m[0].match(new RegExp('\\b' + n + '="([^"]*)"')); return v ? un(v[1]) : ''; };
      if (at('id') !== String(pid) && at('username').toLowerCase() !== pname.toLowerCase() && at('title').toLowerCase() !== pname.toLowerCase()) continue;
      const out = { contentRating: [], 'contentRating!': [], label: [], 'label!': [], at: Date.now() };
      for (const f of ['filterAll', 'filterMovies', 'filterTelevision']) { let v = at(f); try { v = decodeURIComponent(v); } catch {} for (const part of v.split('|')) { const i = part.indexOf('='); if (i < 1) continue; const k = part.slice(0, i); if (k in out) out[k].push(...hideList(part.slice(i + 1))); } }
      for (const k of Object.keys(out)) if (Array.isArray(out[k])) out[k] = [...new Set(out[k])];
      return out;
    }
    return { contentRating: [], 'contentRating!': [], label: [], 'label!': [], at: Date.now() };
  } catch { return null; }
}
// Which Plex libraries exist, and which of them this person's own Plex account can open.
async function plexLibs(s, tok) {
  const get = async t => { const x = await fetch(s.url.replace(/\/+$/, '') + '/library/sections', { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json', 'X-Plex-Token': t } }); if (!x.ok) throw new Error('Plex ' + x.status); return ((await x.json()).MediaContainer || {}).Directory || []; };
  const keys = l => l.map(d => String(d.key)).filter(k => /^\d{1,9}$/.test(k));
  try { const all = keys(await get(s.apiKey || '')); let mine = []; if (tok) { try { mine = keys(await get(tok)).filter(k => all.includes(k)); } catch {} } return { all, mine, at: Date.now() }; }
  catch { return { all: [], mine: [], at: Date.now() }; }
}
function liveView(u, snap, first) {
  const o = { t: snap.t, qb: {}, unraid: {}, plex: {}, sab: {}, health: {} }; if (first) o.hist = {};
  for (const s of db.services) {
    if (!svcOk(u, s)) continue;
    for (const k of ['qb', 'unraid', 'plex', 'sab']) if (snap[k][s.id]) { o[k][s.id] = k === 'plex' ? mineOnly(u, snap[k][s.id]) : snap[k][s.id]; if (k === 'plex' && ownNames(u)) grant(u, s.id, o[k][s.id].map(x => x.thumb)); }
    if (s.id in snap.health) o.health[s.id] = snap.health[s.id];
    if (first && live.hist[s.id]) o.hist[s.id] = live.hist[s.id];
  }
  return o;
}
function liveSend(c) {
  const u = db.users.find(x => x.id === c.uid);
  if (!u || !sessions.has(c.th)) { try { c.res.end(); } catch {} liveStop(c); return; }
  if (c.res.writableLength > 65536 || !live.snap) return;
  c.res.write(`data: ${JSON.stringify(liveView(u, live.snap, !c.sent))}\n\n`); c.sent = true;
}
async function liveTick() {
  if (live.busy || !liveClients.size) return; live.busy = true;
  try { live.snap = await liveBuild(); for (const c of [...liveClients]) liveSend(c); } catch {} finally { live.busy = false; }
}
function liveStop(c) { liveClients.delete(c); if (!liveClients.size && live.timer) { clearInterval(live.timer); live.timer = null; } }
function liveAdd(c) {
  liveClients.add(c); if (!live.timer) live.timer = setInterval(liveTick, +process.env.LIVE_MS || 1000);
  if (live.snap && Date.now() - live.snap.t < 3000) liveSend(c); else liveTick();
}

// ---- Uptime history (hourly buckets, kept for 48 hours) ----
const UPF = path.join(DATA, 'uptime.json'), UPB = 3600000, UPN = 48; let uptime = {}; try { uptime = JSON.parse(fs.readFileSync(UPF, 'utf8')); } catch {}
function uptNote(id, ok) {
  const b = Math.floor(Date.now() / UPB) * UPB, a = uptime[id] || (uptime[id] = []); let e = a[a.length - 1];
  if (!e || e.b !== b) { e = { b, ok: 0, n: 0 }; a.push(e); while (a.length > UPN) a.shift(); }
  e.n++; if (ok) e.ok++;
}
const uptBars = id => { const now = Math.floor(Date.now() / UPB) * UPB, m = new Map((uptime[id] || []).map(e => [e.b, e]));
  return Array.from({ length: UPN }, (_, i) => { const e = m.get(now - (UPN - 1 - i) * UPB); return e && e.n ? +(e.ok / e.n).toFixed(3) : null; }); };
const uptPct = id => { const a = uptime[id] || [], n = a.reduce((s, e) => s + e.n, 0); return n ? +(a.reduce((s, e) => s + e.ok, 0) / n * 100).toFixed(1) : null; };
function uptSave() { if (DEMO) return; try { fs.writeFileSync(UPF + '.tmp', JSON.stringify(uptime)); fs.renameSync(UPF + '.tmp', UPF); } catch {} }
if (DEMO) for (const x of db.services) uptime[x.id] = Array.from({ length: UPN }, (_, i) => ({ b: Math.floor(Date.now() / UPB) * UPB - (UPN - 1 - i) * UPB, n: 12, ok: (x.type === 'prowlarr' && i > 30 && i < 34) || (x.type === 'readarr' && i === 12) ? 5 : 12 }));
if (DEMO && !db.traffic) { db.traffic = { last: {}, days: {} }; for (let i = 1; i < 10; i++) db.traffic.days[dayKey(Date.now() - i * 864e5)] = { d: Math.round((14 + 9 * Math.sin(i * 1.7)) * 1e9), u: Math.round((6 + 4 * Math.cos(i * 1.3)) * 1e9) }; }
if (DEMO) db.statusLinks.push({ id: 'demo-link', name: 'Living room tablet', hash: th('demo-status-page-token-0001'), at: Date.now(), used: 0, scopes: { apps: true, traffic: true, downloads: true, upcoming: true, watching: true } });
// ---------- Tracker sites: browsed through GoatMediaStackarr, with or without the VPN (lib/sites.js) ----------
const sitesLib = require('./lib/sites');
const siteTokens = new Map(); // token -> { site, uid, exp, last }
const SITEFETCH = process.env.SITEFETCH_URL || 'http://127.0.0.1:8899';
// TMDB through the VPN: some Indian internet providers (Jio, for one) cut connections to TMDB, which Discover, Box
// office, title pages and the release tracker all read. With the VPN on, GoatMediaStackarr's own requests to TMDB go
// through the VPN helper (sitefetch.js) instead; if the helper cannot be reached they go directly, as before.
// TMDB_VPN=false keeps them direct.
const directFetch = globalThis.fetch;
const viaVpnHost = h => /(^|\.)(themoviedb\.org|tmdb\.org)$/i.test(h);
let vpnSeen = { at: 0, on: false };
const vpnUp = () => { if (Date.now() - vpnSeen.at > 10000) { const v = goatRead(path.join(GOAT_RUN, 'vpn.json')); vpnSeen = { at: Date.now(), on: !!(v && v.enabled) }; } return vpnSeen.on; };
const tmdbVpnOn = () => !!GOAT_MANAGED && !/^(0|false|no|off)$/i.test(process.env.TMDB_VPN || '') && vpnUp();
globalThis.fetch = async function fetchMaybeVpn(input, init) {
  init = init || {};
  let u; try { u = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url); } catch { return directFetch(input, init); }
  if (!viaVpnHost(u.hostname) || !tmdbVpnOn() || (init.method && !/^(GET|HEAD)$/i.test(init.method))) return directFetch(input, init);
  const h = {}; new Headers(init.headers || {}).forEach((v, k) => { h[k] = v; });
  let r;
  try { r = await directFetch(SITEFETCH + '/fetch', { method: 'POST', signal: init.signal,
    headers: { 'X-Goat-Url': u.href, 'X-Goat-Method': init.method || 'GET', 'X-Goat-Headers': Buffer.from(JSON.stringify(h)).toString('base64') } }); }
  catch (e) { if (e && (e.name === 'AbortError' || e.name === 'TimeoutError')) throw e; return directFetch(input, init); }
  if (r.status !== 200) return directFetch(input, init);
  let rh = {}; try { rh = JSON.parse(Buffer.from(r.headers.get('x-goat-headers') || '', 'base64').toString()); } catch {}
  delete rh['set-cookie'];
  const st = +r.headers.get('x-goat-status') || 502;
  return new Response([204, 205, 304].includes(st) ? null : r.body, { status: st, headers: rh });
};
const siteCache = sitesLib.memCache({ maxBytes: (+process.env.SITE_CACHE_MB || 250) * 1e6, ttl: 24 * 3600e3 });
const pubSite = x => ({ id: x.id, name: x.name, url: x.url, vpn: !!x.vpn, category: x.category || '', signedIn: Object.values(x.jar || {}).some(c => Object.keys(c).length > 0) });
const qbFirst = () => db.services.find(x => x.type === 'qbittorrent' && x.managed) || db.services.find(x => x.type === 'qbittorrent');
// Is this address inside your home network? Looked up once every 10 minutes per name, not on every picture.
const hostCheck = new Map();
const privateHost = async host => {
  if (/^(1|true|yes)$/i.test(process.env.SITES_ALLOW_PRIVATE || '')) return false;
  const h = String(host).replace(/^\[|\]$/g, '').replace(/:\d+$/, '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  const c = hostCheck.get(h); if (c && Date.now() - c.at < 600e3) return c.v;
  let ip = h; if (!require('net').isIP(h)) { try { ip = (await require('dns').promises.lookup(h)).address; } catch { return false; } }
  const v = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd]|fe80)/i.test(ip);
  if (hostCheck.size > 500) hostCheck.clear(); hostCheck.set(h, { v, at: Date.now() }); return v;
};
// Sites set cookies on almost every answer; write them to disk a few seconds later, once, instead of on every picture.
let siteSaveT = null;
const siteSaveSoon = () => { if (!siteSaveT) siteSaveT = setTimeout(() => { siteSaveT = null; save(); }, 3000); };
const readAll = async body => body ? Buffer.from(await new Response(body).arrayBuffer()) : Buffer.alloc(0);
// One request to a tracker site, straight or through the VPN helper. The body is a stream, read as it arrives.
async function siteFetch(site, url, { method = 'GET', headers = {}, body } = {}) {
  if (site.vpn) {
    if (!GOAT_MANAGED && !process.env.SITEFETCH_URL) throw Object.assign(new Error('Going through the VPN needs the GoatMediaStackarr container.'), { plain: true });
    const v = goatRead(path.join(GOAT_RUN, 'vpn.json'));
    if (GOAT_MANAGED && (!v || !v.enabled)) throw Object.assign(new Error('The VPN is off. Turn it on on the Stack page, or change this site to go without the VPN.'), { plain: true });
    let r;
    try { r = await fetch(SITEFETCH + '/fetch', { method: 'POST', signal: AbortSignal.timeout(130000), body: body || undefined,
      headers: { 'X-Goat-Url': url, 'X-Goat-Method': method, 'X-Goat-Headers': Buffer.from(JSON.stringify(headers)).toString('base64') } }); }
    catch { throw Object.assign(new Error('The VPN is not connected right now, so the site cannot be reached. Look at the VPN on the Stack page.'), { plain: true }); }
    if (r.status !== 200) throw Object.assign(new Error('The site could not be reached through the VPN (' + (await r.text()).slice(0, 120) + ').'), { plain: true });
    let h = {}; try { h = JSON.parse(Buffer.from(r.headers.get('x-goat-headers') || '', 'base64').toString()); } catch {}
    return { status: +r.headers.get('x-goat-status') || 502, headers: h, body: r.body };
  }
  let r; try { r = await fetch(url, { method, headers, body: body || undefined, redirect: 'manual', signal: AbortSignal.timeout(120000) }); }
  catch (e) { throw Object.assign(new Error('The site could not be reached (' + ((e.cause && e.cause.code) || e.message) + ').'), { plain: true }); }
  const h = {}; r.headers.forEach((v, k) => { if (k !== 'set-cookie' && k !== 'content-length' && k !== 'content-encoding') h[k] = v; }); h['set-cookie'] = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  return { status: r.status, headers: h, body: r.body };
}
const rawBody = (req, max = 20e6) => new Promise((ok, no) => { const c = []; let n = 0; req.on('data', x => { n += x.length; if (n > max) { req.destroy(); no(new Error('too big')); } else c.push(x); }); req.on('end', () => ok(Buffer.concat(c))); req.on('error', no); });
// The same person opening the same site keeps the same address, so the phone's own cache works across visits.
const siteOpen = (site, uid, to) => {
  for (const [k, v] of siteTokens) if (v.exp < Date.now()) siteTokens.delete(k);
  let token = [...siteTokens].find(([, v]) => v.site === site.id && v.uid === uid)?.[0];
  if (!token) { token = crypto.randomBytes(24).toString('base64url'); siteTokens.set(token, { site: site.id, uid, exp: Date.now() + 12 * 3600e3, last: '' }); }
  else siteTokens.get(token).exp = Date.now() + 12 * 3600e3;
  return sitesLib.prox(to || site.url, site.url, '/site/' + token);
};
// Adds a magnet link or a .torrent file to qBittorrent, into the site's category.
async function siteAdd(site, what) {
  const s = qbFirst(); if (!s) throw Object.assign(new Error('There is no qBittorrent to add it to.'), { plain: true });
  const opts = site && site.category ? { category: site.category } : {};
  if (what.magnet) { const out = await qb(s, '/api/v2/torrents/add', { urls: what.magnet, ...opts }); if (String(out).trim() === 'Fails.') throw Object.assign(new Error('qBittorrent did not accept that magnet link.'), { plain: true }); }
  else await qbUpload(s, opts, [{ name: String(what.name || 'download.torrent').replace(/[^\w.\- ]/g, '_').slice(0, 120), buf: what.buf }]);
  audit('GoatMediaStackarr', 'Added a download from a site', `${site ? site.name : 'Tracker search'}: ${String(what.name || what.magnet || '').slice(0, 120)}`);
  feed('@admins', 'download', 'Added to downloads', `${String(what.name || 'A magnet link').slice(0, 100)}${site ? ' from ' + site.name : ''}`, 'downloads');
  notify('grabbed', 'Added to downloads', `${String(what.name || 'A magnet link').slice(0, 100)}${site ? ' from ' + site.name : ''}`).catch(() => {});
}
async function siteHandle(req, res, p) {
  const send2 = (code, html) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "sandbox allow-scripts; frame-ancestors 'self'", 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer' }); res.end(html); };
  const m = /^\/site\/([\w-]{20,80})\/(.*)$/.exec(p), tok = m && siteTokens.get(m[1]);
  const site = tok && tok.exp > Date.now() && db.sites.find(x => x.id === tok.site), who = tok && userOf(tok.uid);
  if (!site || !who || who.role !== 'admin') return send2(403, sitesLib.donePage(false, 'This link has expired', 'Open the site again from GoatMediaStackarr (Trackers).'));
  tok.exp = Date.now() + 12 * 3600e3;
  const pre = '/site/' + m[1], q = new URL(req.url, 'http://x');
  const gz = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
  const headOf = (status, type, len, extra = {}) => ({ 'Content-Type': type, ...(len != null ? { 'Content-Length': len } : {}),
    'Cache-Control': sitesLib.cacheable(type) ? 'private, max-age=86400' : 'no-store', Vary: 'Accept-Encoding',
    // Shown inside GoatMediaStackarr's own Trackers page (a frame there), never inside anyone else's site; still sandboxed,
    // so the site's scripts run as nobody and cannot reach GoatMediaStackarr or your sign-in.
    'Content-Security-Policy': "sandbox allow-forms allow-scripts allow-popups allow-popups-to-escape-sandbox allow-modals; frame-ancestors 'self'", 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', ...extra });
  // A whole answer we already have: text is compressed for the phone.
  const sendBuf = (status, type, buf, extra) => {
    if (req.method === 'HEAD') { res.writeHead(status, headOf(status, type, buf.length, extra)); return res.end(); }
    if (gz && buf.length > 1024 && sitesLib.squeezable(type)) return zlib.gzip(buf, { level: 5 }, (e, z) => {
      if (e) { res.writeHead(status, headOf(status, type, buf.length, extra)); return res.end(buf); }
      res.writeHead(status, headOf(status, type, z.length, { ...extra, 'Content-Encoding': 'gzip' })); res.end(z); });
    res.writeHead(status, headOf(status, type, buf.length, extra)); res.end(buf);
  };
  try {
    if (m[2] === '_grab') { const mg = q.searchParams.get('m') || ''; if (!/^magnet:\?/i.test(mg)) return send2(400, sitesLib.donePage(false, 'Not a magnet link', ''));
      await siteAdd(site, { magnet: mg, name: (/[?&]dn=([^&]+)/.exec(mg) || [])[1] ? decodeURIComponent((/[?&]dn=([^&]+)/.exec(mg))[1].replace(/\+/g, ' ')) : '' });
      return send2(200, sitesLib.donePage(true, 'Added to qBittorrent', 'The magnet link is downloading' + (site.category ? ` in the ${site.category} category.` : '.'))); }
    const target = sitesLib.real(m[2], q.search);
    if (!target) return send2(404, sitesLib.donePage(false, 'Not found', ''));
    if (await privateHost(target.host)) return send2(403, sitesLib.donePage(false, 'Not allowed', 'The site browser only opens sites on the internet.'));
    const ckey = site.id + '|' + target.href, get = ['GET', 'HEAD'].includes(req.method);
    // Kept from an earlier page: no trip through the VPN at all.
    const hit = get && siteCache.get(ckey);
    if (hit) return sendBuf(200, hit.type, /text\/css/i.test(hit.type) ? Buffer.from(sitesLib.rwCss(hit.buf.toString('utf8'), target.href, pre)) : hit.buf, { 'X-Goat-Cache': 'hit' });
    const hd = { 'user-agent': String(req.headers['user-agent'] || 'Mozilla/5.0').slice(0, 300), accept: String(req.headers.accept || '*/*').slice(0, 300), 'accept-language': String(req.headers['accept-language'] || 'en').slice(0, 100) };
    const ck = sitesLib.cookieHeader(site.jar, target.hostname, target.pathname); if (ck) hd.cookie = ck;
    if (tok.last) hd.referer = tok.last;
    let body;
    if (!get) { body = await rawBody(req); if (req.headers['content-type']) hd['content-type'] = String(req.headers['content-type']); hd.origin = target.origin; }
    const r = await siteFetch(site, target.href, { method: req.method, headers: hd, body });
    const cookies = (r.headers['set-cookie'] || []).length > 0;
    if (sitesLib.store(site.jar, target.hostname, r.headers['set-cookie'])) siteSaveSoon();
    if (r.status >= 300 && r.status < 400 && r.headers.location) {
      if (r.body) r.body.cancel().catch(() => {});
      const loc = String(r.headers.location);
      if (/^magnet:/i.test(loc)) { await siteAdd(site, { magnet: loc }); return send2(200, sitesLib.donePage(true, 'Added to qBittorrent', 'The magnet link is downloading.')); }
      res.writeHead(302, { Location: sitesLib.prox(loc, target.href, pre), 'Cache-Control': 'no-store', 'X-Frame-Options': 'SAMEORIGIN' }); return res.end();
    }
    const ct = String(r.headers['content-type'] || ''), disp = r.headers['content-disposition'];
    const extra = disp ? { 'Content-Disposition': disp } : {};
    const torrentish = /bittorrent/i.test(ct) || /\.torrent/i.test(disp || '') || /\.torrent$/i.test(target.pathname);
    const html = /text\/html|application\/xhtml/i.test(ct), css = /text\/css/i.test(ct);
    // Pictures, styles, scripts and fonts are kept even when the site sets a cookie with them (most trackers do on
    // every answer, which used to mean nothing was ever kept); the cookie itself is still saved above.
    const keep = get && r.status === 200 && sitesLib.cacheable(ct) && !/no-store/i.test(r.headers['cache-control'] || '');
    if (torrentish || html || css) {
      const buf = await readAll(r.body);
      if (r.status === 200 && sitesLib.isTorrent(r.headers, target.pathname, buf)) {
        const fn = (/filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(disp || '') || [])[1] || decodeURIComponent(target.pathname.split('/').pop() || 'download.torrent');
        await siteAdd(site, { buf, name: fn });
        return send2(200, sitesLib.donePage(true, 'Added to qBittorrent', `${fn} is downloading` + (site.category ? ` in the ${site.category} category.` : '.')));
      }
      const cs = (/charset=([\w-]+)/i.exec(ct) || [])[1] || 'utf-8', text = () => { try { return new TextDecoder(cs).decode(buf); } catch { return buf.toString('utf8'); } };
      if (html) {
        if (r.status === 200) tok.last = target.href;
        return sendBuf(r.status, 'text/html; charset=utf-8', Buffer.from(sitesLib.rwHtml(text(), target.href, pre, `${site.name} · ${site.vpn ? 'through the VPN' : 'without the VPN'}`)), extra);
      }
      if (css) { const raw = text(); if (keep) siteCache.put(ckey, { type: 'text/css; charset=utf-8', buf: Buffer.from(raw) });
        return sendBuf(r.status, 'text/css; charset=utf-8', Buffer.from(sitesLib.rwCss(raw, target.href, pre)), extra); }
      return sendBuf(r.status, ct || 'application/octet-stream', buf, extra);
    }
    // Pictures, scripts, fonts and the rest go on to the phone as they arrive (compressed when it is text),
    // and are kept for the next page when they are the kind that does not change.
    const type = ct || 'application/octet-stream', squeeze = gz && sitesLib.squeezable(type);
    res.writeHead(r.status, headOf(r.status, type, null, { ...extra, ...(squeeze ? { 'Content-Encoding': 'gzip' } : {}) }));
    if (req.method === 'HEAD' || !r.body) { if (r.body) r.body.cancel().catch(() => {}); return res.end(); }
    const src = require('stream').Readable.fromWeb(r.body), parts = []; let n = 0, ok = keep;
    if (ok) src.on('data', c => { n += c.length; if (n > 8e6) { ok = false; parts.length = 0; } else parts.push(c); });
    src.on('end', () => { if (ok) siteCache.put(ckey, { type, buf: Buffer.concat(parts) }); });
    src.on('error', () => res.destroy()); res.on('close', () => { if (!res.writableFinished) src.destroy(); });
    if (squeeze) { const z = zlib.createGzip({ level: 5 }); z.on('error', () => res.destroy()); src.pipe(z).pipe(res); } else src.pipe(res);
  } catch (e) {
    if (res.headersSent) return res.destroy();
    return send2(502, sitesLib.donePage(false, 'Could not open this page', e.plain ? e.message : 'Something went wrong: ' + String(e.message || e).slice(0, 160)));
  }
}

async function qbUpload(s, fields, files) {
  await qb(s, '/api/v2/app/version');
  const u = s.url.replace(/\/+$/, ''), fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  for (const f of files) fd.append('torrents', new Blob([f.buf], { type: 'application/x-bittorrent' }), f.name);
  const x = await fetch(u + '/api/v2/torrents/add', { method: 'POST', signal: AbortSignal.timeout(20000), headers: { Cookie: qbCookie[s.id], Referer: u }, body: fd });
  const r = (await x.text()).trim();
  if (!x.ok || r === 'Fails.') throw new Error(r || 'qBittorrent refused the file');
}
// ---- Recycle bin (Settings → Recycle bin): what the dashboard deletes waits there for a few days first ----
const BIN = require('./lib/recyclebin'), BIN_DIR = path.join(DATA, 'recycle');
const binDays = () => { const d = (db.settings || {}).binDays; return d === 0 ? 0 : d > 0 ? Math.min(90, Math.round(d)) : 7; };
const binList = () => (db.bin = Array.isArray(db.bin) ? db.bin : []);
/** Moves [paths] into the bin and remembers how to put them back ([restore]). Null when the bin is off or the files
 *  cannot be moved there (another disk, not reachable from here): the caller then deletes them as before. */
function binPut(paths, meta, keepUnder) {
  if (!binDays() || !paths.length) return null;
  let r; try { r = BIN.stash(paths, keepUnder); } catch { return null; }
  if (!r.ok || !r.items.length) return null;
  const e = { id: r.id, at: Date.now(), size: r.size, items: r.items, ...meta };
  binList().push(e); save();
  return e;
}
function binSweep() {
  const days = binDays(), list = binList(), keep = [];
  // A disk that is nearly full: what waits in the bin there goes for good, oldest first, until it has room again.
  const tight = BIN.tight(list);
  for (const e of list.slice().sort((a, b) => a.at - b.at)) {
    if (!tight.size) break;
    const on = e.items.some(m => [...tight].some(t => m.to.startsWith(t + path.sep)));
    if (!on) continue;
    BIN.drop(e); try { fs.unlinkSync(path.join(BIN_DIR, e.id + '.torrent')); } catch {}
    e.gone = true; console.log(`[goat] Recycle bin: deleted "${e.name}" for good to make room (the disk is nearly full).`);
    for (const t of [...tight]) if (BIN.used(t) <= BIN.FULL) tight.delete(t);
  }
  for (const e of list) {
    if (e.gone) continue;
    const old = Date.now() - e.at > (days || 0) * 864e5;
    if (old) { BIN.drop(e); try { fs.unlinkSync(path.join(BIN_DIR, e.id + '.torrent')); } catch {} }
    else if (BIN.intact(e)) keep.push(e);
  }
  if (keep.length !== list.length) { db.bin = keep; save(); }
}
// qBittorrent's .torrent file for a torrent (4.5 and newer), as bytes; null when it cannot give one.
async function qbExport(s, hash) {
  try {
    await qb(s, '/api/v2/app/version');
    const u = s.url.replace(/\/+$/, '');
    const x = await fetch(u + '/api/v2/torrents/export?hash=' + encodeURIComponent(hash), { signal: AbortSignal.timeout(15000), headers: { Cookie: qbCookie[s.id], Referer: u } });
    const b = Buffer.from(await x.arrayBuffer());
    return x.ok && b.length > 20 && b[0] === 0x64 ? b : null;
  } catch { return null; }
}
/** Removes qBittorrent torrents with their files, the files going into the bin when it can take them.
 *  Returns how many went to the bin; the rest are deleted by qBittorrent as before. */
async function qbBinDelete(s, hashes, by) {
  let binned = 0;
  const rest = [];
  for (const h of hashes) {
    let done = false;
    try {
      const t = ((await qb(s, '/api/v2/torrents/info?hashes=' + encodeURIComponent(h))) || [])[0];
      const files = t ? await qb(s, '/api/v2/torrents/files?hash=' + encodeURIComponent(h)) : null;
      if (t && Array.isArray(files) && files.length && binDays()) {
        // Where the files are now: the finished folder, or the "incomplete" one while it still downloads.
        const exists = p => fs.existsSync(p) || fs.existsSync(p + '.!qB');
        const base = [t.save_path, t.download_path].filter(Boolean).find(b => files.some(f => exists(path.join(b, f.name))));
        if (base) {
          const paths = files.flatMap(f => [path.join(base, f.name), path.join(base, f.name) + '.!qB']).filter(p => fs.existsSync(p));
          const torrent = await qbExport(s, h);
          // Removed from qBittorrent first, so it lets go of the files, then they are moved.
          await qb(s, '/api/v2/torrents/delete', { hashes: h, deleteFiles: 'false' });
          const e = binPut(paths, { kind: 'torrent', name: cut(t.name, 200), by, sid: s.id, app: s.name,
            restore: { save: t.save_path, base, category: t.category || '', tags: t.tags || '', magnet: torrent ? '' : cut(t.magnet_uri, 4000) } }, base);
          if (e) {
            if (torrent) { fs.mkdirSync(BIN_DIR, { recursive: true }); fs.writeFileSync(path.join(BIN_DIR, e.id + '.torrent'), torrent, { mode: 0o600 }); }
            binned++; done = true;
          } else {
            // Could not be moved: deleted here, as qBittorrent would have done.
            for (const p of paths) try { fs.rmSync(p, { recursive: true, force: true }); } catch {}
            done = true;
          }
        }
      }
    } catch {}
    if (!done) rest.push(h);
  }
  if (rest.length) await qb(s, '/api/v2/torrents/delete', { hashes: rest.join('|'), deleteFiles: 'true' });
  return binned;
}
/** Puts a bin entry back: the files where they were, and the torrent or title back in its app. */
async function binRestore(e) {
  const sv = e.sid && db.services.find(x => x.id === e.sid);
  if (e.sid && !sv) throw Object.assign(new Error(`${e.app || 'The app it came from'} is no longer set up`), { plain: true });
  BIN.restore(e);
  db.bin = binList().filter(x => x.id !== e.id); save();
  const R = e.restore || {};
  if (e.kind === 'torrent') {
    const f = path.join(BIN_DIR, e.id + '.torrent'), opts = { category: R.category, tags: R.tags, savepath: R.save, skip_checking: 'false' };
    if (R.base && R.base !== R.save) Object.assign(opts, { downloadPath: R.base, useDownloadPath: 'true' });
    if (fs.existsSync(f)) { await qbUpload(sv, opts, [{ name: 'restored.torrent', buf: fs.readFileSync(f) }]); fs.unlinkSync(f); }
    else if (R.magnet) await qb(sv, '/api/v2/torrents/add', { urls: R.magnet, ...opts });
  } else if (e.kind === 'title') {
    const tv = sv.type === 'sonarr', o = { ...R.item };
    for (const k of ['id', 'added', 'statistics', 'movieFile', 'movieFileId', 'hasFile', 'sizeOnDisk']) delete o[k];
    o.addOptions = tv ? { searchForMissingEpisodes: false, monitor: 'none' } : { searchForMovie: false };
    await ext(sv, `/api/v3/${tv ? 'series' : 'movie'}`, { method: 'POST', body: JSON.stringify(o) });
    swrDrop('lib:' + sv.id);
  } else if (e.kind === 'files' && sv) {
    await ext(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify(sv.type === 'sonarr' ? { name: 'RescanSeries', seriesId: R.parent } : { name: 'RescanMovie', movieIds: [R.parent], movieId: R.parent }) });
    swrDrop('lib:' + sv.id);
  }
}
// ---- Upgrades: what is below the quality its profile wants (Radarr's and Sonarr's "cutoff unmet"), and one search for all.
async function upgradeList(per = 30) {
  const out = [];
  for (const sv of db.services.filter(x => x.type === 'radarr' || x.type === 'sonarr')) {
    try {
      const tv = sv.type === 'sonarr';
      const [w, prof] = await Promise.all([ext(sv, `/api/v3/wanted/cutoff?page=1&pageSize=${per}&sortKey=${tv ? 'episodes.airDateUtc' : 'movieMetadata.sortTitle'}&sortDirection=${tv ? 'descending' : 'ascending'}&monitored=true${tv ? '&includeSeries=true&includeEpisodeFile=true' : ''}`),
        ext(sv, '/api/v3/qualityprofile').catch(() => [])]);
      const pname = id => ((prof || []).find(x => x.id === id) || {}).name || '';
      const items = (w.records || []).map(x => tv
        ? { id: x.id, title: `${(x.series || {}).title || ''} S${pad2(x.seasonNumber)}E${pad2(x.episodeNumber)}`, sub: x.title || '', quality: (((x.episodeFile || {}).quality || {}).quality || {}).name || '', size: (x.episodeFile || {}).size || 0, wants: pname((x.series || {}).qualityProfileId), parent: x.seriesId }
        : { id: x.id, title: x.title + (x.year ? ` (${x.year})` : ''), sub: '', quality: (((x.movieFile || {}).quality || {}).quality || {}).name || '', size: (x.movieFile || {}).size || 0, wants: pname(x.qualityProfileId), parent: x.id });
      out.push({ sid: sv.id, name: sv.name, type: sv.type, total: w.totalRecords || items.length, items });
    } catch (e) { out.push({ sid: sv.id, name: sv.name, type: sv.type, total: 0, items: [], error: cut(e.message, 200) }); }
  }
  return out;
}
// ---- Better copies (Home): titles about to be replaced by a better copy (never ones that already were). Two kinds:
//  now   a better copy is downloading for something already in the library (Radarr's or Sonarr's queue)
//  soon  a film below the quality its profile wants whose digital or disc release is around now, when Radarr finds
//        the better copy (a telecine or cam that a WEB-DL or Blu-ray replaces), with the date
const QNAME = q => ((q || {}).quality || {}).name || '';
// What a copy was made from: 2 a disc, 1 the web, 0 anything before those. A release only brings a better copy than one from
// an earlier source: a WEB-DL already is the digital release.
const srcRank = q => /blu-?ray|remux|br-?disk/i.test(q) ? 2 : /web/i.test(q) ? 1 : 0;
const LOWQ = /cam|telesync|telecine|workprint|dvdscr|regional|\bts\b|\btc\b/i;
let upFeedC = { t: 0, v: null };
async function upgradeFeed() {
  if (upFeedC.v && Date.now() - upFeedC.t < 3 * 60e3) return upFeedC.v;
  const now = Date.now(), since = new Date(now - 7 * DAY).toISOString(), out = [];
  const poster = o => { o = o || {}; const i = (o.images || []).find(x => x.coverType === 'poster') || {}; return i.remoteUrl || o.remotePoster || ''; };
  for (const sv of db.services.filter(x => x.type === 'radarr' || x.type === 'sonarr')) {
    const tv = sv.type === 'sonarr';
    try {
      const [queue, hist, cutoff] = await Promise.all([
        ext(sv, `/api/v3/queue?page=1&pageSize=200&${tv ? 'includeSeries=true&includeEpisode=true' : 'includeMovie=true'}`).catch(() => ({ records: [] })),
        ext(sv, `/api/v3/history/since?date=${encodeURIComponent(since)}&${tv ? 'includeSeries=true&includeEpisode=true' : 'includeMovie=true'}`).catch(() => []),
        tv ? Promise.resolve({ records: [] }) : ext(sv, '/api/v3/wanted/cutoff?page=1&pageSize=250&sortKey=movieMetadata.sortTitle&sortDirection=ascending&monitored=true').catch(() => ({ records: [] }))]);
      const busy = new Set(), idOf = r => tv ? 'e' + r.episodeId : 'm' + r.movieId;
      // Already in the library: a download stays in the queue for a while after its import, and then the title has a file
      // (this very download), also when it is new and replaced nothing.
      const came = new Set((Array.isArray(hist) ? hist : hist.records || []).filter(h => h.eventType === 'downloadFolderImported' && h.downloadId).map(h => idOf(h) + '|' + String(h.downloadId).toLowerCase()));
      const over = r => /^(imported|importBlocked|failed|failedPending|ignored)$/i.test(r.trackedDownloadState || '') || came.has(idOf(r) + '|' + String(r.downloadId || '').toLowerCase())
        || (r.statusMessages || []).some(m => (m.messages || []).some(t => /not an? .*upgrade/i.test(t)));
      // now
      for (const r of (queue.records || [])) {
        const it = tv ? r.episode : r.movie; if (!it || !it.hasFile || over(r)) continue;
        const o = tv ? r.series : r.movie; busy.add(idOf(r));
        out.push({ kind: 'now', sid: sv.id, tv, id: tv ? r.seriesId : r.movieId, tmdb: +(o || {}).tmdbId || 0, title: (o || {}).title || '', year: +(o || {}).year || 0, poster: poster(o),
          sub: tv && r.episode ? `S${pad2(r.episode.seasonNumber)}E${pad2(r.episode.episodeNumber)}` : '',
          from: tv ? '' : QNAME((r.movie.movieFile || {}).quality), to: QNAME(r.quality), done: r.size ? Math.round((1 - (r.sizeleft || 0) / r.size) * 100) : 0, left: r.timeleft || '', at: now });
      }
      // soon: films only (episodes have no release dates to go by)
      for (const x of (cutoff.records || [])) {
        if (busy.has('m' + x.id)) continue;
        const q = QNAME((x.movieFile || {}).quality), have = srcRank(q);
        const dates = [['digital', x.digitalRelease, 1], ['disc', x.physicalRelease, 2]].filter(d => d[2] > have).map(([k, d]) => [k, Date.parse(d || '')]).filter(([, t]) => !isNaN(t) && t > now - 14 * DAY && t < now + 21 * DAY).sort((a, b) => a[1] - b[1]);
        if (!dates.length) continue;
        out.push({ kind: 'soon', sid: sv.id, tv: false, id: x.id, tmdb: +x.tmdbId || 0, title: x.title || '', year: +x.year || 0, poster: poster(x), sub: '', from: q, to: '', low: LOWQ.test(q),
          release: dates[0][0], at: dates[0][1] });
      }
    } catch {}
  }
  const rank = { now: 0, soon: 1 };
  out.sort((a, b) => rank[a.kind] - rank[b.kind] || a.at - b.at);
  upFeedC = { t: Date.now(), v: out.slice(0, 40) };
  return upFeedC.v;
}
// Once a week the admins hear how many titles could be better, when there are any.
async function upgradeTick() {
  const st = db.settings || (db.settings = {});
  if (Date.now() - (st.upgAt || 0) < 7 * 864e5) return;
  st.upgAt = Date.now(); save();
  const l = await upgradeList(1), n = l.reduce((a, x) => a + x.total, 0);
  if (n) feed('@admins', 'info', `${n} title${n === 1 ? '' : 's'} could be better quality`, l.filter(x => x.total).map(x => `${x.name}: ${x.total}`).join(', ') + '. Health → Upgrades searches for better copies.', 'upgrades');
}
// ---- Watch together: a watch party. Someone picks a title on Plex or Jellyfin and a time, and invites people; each
// gets a notification with the party's page: a countdown, "Open in Plex/Jellyfin", and who is watching it now and how
// far each is from the host, so everyone can line up.
const partyNames = u => [u.name, u.plex && u.plex.name, u.plexName].filter(Boolean).map(x => String(x).trim().toLowerCase());
const partyList = () => (db.parties = Array.isArray(db.parties) ? db.parties.filter(x => Date.now() - x.at < 864e5) : []);
const partyOf = (u, x) => x && (x.host === u.id || (x.invite || []).includes(u.id) || u.role === 'admin');
async function partyView(x) {
  const sv = db.services.find(y => y.id === x.sid);
  const sessions = sv ? (live.cur.plex[sv.id] || await mediaSessions(sv).catch(() => [])) : [];
  const same = z => String(z.title || '').toLowerCase() === String(x.title).toLowerCase() && (!x.sub || x.kind !== 'episode' || String(z.sub || '').toLowerCase() === String(x.sub).toLowerCase());
  const people = [x.host, ...(x.invite || [])].map(id => db.users.find(u => u.id === id)).filter(Boolean);
  const host = people[0], at = Date.now();
  const rows = people.map(u => { const z = sessions.find(y => same(y) && partyNames(u).includes(String(y.user || '').trim().toLowerCase()));
    return { id: u.id, name: u.name, host: u === host, watching: !!z, state: z ? z.state : '', offset: z ? +z.offset || 0 : 0, player: z ? cut(z.player, 60) : '' }; });
  const h = rows[0] && rows[0].watching ? rows[0].offset : null;
  for (const r of rows) r.behind = h != null && r.watching && !r.host ? Math.round((h - r.offset) / 1000) : null;
  let machine = '', server = '';
  const plexMidCache = globalThis.__plexMid || (globalThis.__plexMid = {});
  if (sv && sv.type === 'plex') { if (!plexMidCache[sv.id]) try { plexMidCache[sv.id] = (((await plexGet(sv, '/identity')).MediaContainer) || {}).machineIdentifier || ''; } catch {} machine = plexMidCache[sv.id] || ''; }
  if (sv && isJF(sv)) try { server = ((await (await jfGet(sv, '/System/Info/Public')).json()) || {}).Id || ''; } catch {}
  return { id: x.id, sid: x.sid, app: sv ? sv.type : '', appName: sv ? sv.name : '', managed: !!(sv && sv.managed), url: sv && !sv.managed ? String(sv.url || '') : '', machine, server,
    key: x.key, title: x.title, sub: x.sub, kind: x.kind, thumb: x.thumb, at: x.at, now: at, hostName: host ? host.name : '', people: rows };
}
// ---- Offline: a movie or episode saved on the phone. The phone gets a short-lived link (no sign-in in it) and Plex or
// Jellyfin makes a smaller copy as it is fetched (720p and so on), or sends the original file.
const watchCache = new Map();
const OFF_Q = { orig: null, 1080: { w: 1920, h: 1080, kbps: 8000 }, 720: { w: 1280, h: 720, kbps: 3000 }, 480: { w: 854, h: 480, kbps: 1500 } };
const offTickets = new Map();
// ---- The app's own player: a short-lived link (no sign-in, no Plex or Jellyfin key in it) to the original file, or to
// a stream Plex or Jellyfin makes smaller as it plays (HLS). Everything under the link is passed on to Plex or Jellyfin
// with the key added, and playlists are rewritten so no key or server address leaks into them.
const playTickets = new Map();
function playUpstream(sv, t, rest, query) {
  const base = sv.url.replace(/\/+$/, ''), Q = OFF_Q[t.q] || OFF_Q[720], qs = new URLSearchParams(query || '');
  if (sv.type === 'plex') {
    if (rest === 'master.m3u8') {
      const ps = new URLSearchParams({ path: '/library/metadata/' + t.key, mediaIndex: '0', partIndex: '0', protocol: 'hls', fastSeek: '1', directPlay: '0', directStream: '1', directStreamAudio: '1',
        videoQuality: '100', videoResolution: `${Q.w}x${Q.h}`, maxVideoBitrate: String(Q.kbps), subtitles: 'burn', subtitleSize: '100', audioBoost: '100', session: t.session, offset: String(t.from || 0),
        'X-Plex-Session-Identifier': t.session, 'X-Plex-Client-Identifier': 'goatmediastackarr-player-' + t.session, 'X-Plex-Product': 'GoatMediaStackarr', 'X-Plex-Platform': 'Chrome' });
      // The web page's player: only what every browser plays (H.264 video, AAC sound, 8-bit). Video that already is
      // H.264 is passed through as it is; HEVC, AC3, DTS and the like are made into those.
      if (t.web) ps.set('X-Plex-Client-Profile-Extra', [
        'add-transcode-target(type=videoProfile&context=streaming&protocol=hls&container=mpegts&videoCodec=h264&audioCodec=aac)',
        'add-limitation(scope=videoCodec&scopeName=h264&type=upperBound&name=video.bitDepth&value=8)',
        'add-limitation(scope=videoAudioCodec&scopeName=aac&type=upperBound&name=audio.channels&value=2)'].join('+'));
      return `${base}/video/:/transcode/universal/start.m3u8?${ps}&X-Plex-Token=${encodeURIComponent(sv.apiKey || '')}`;
    }
    qs.set('X-Plex-Token', sv.apiKey || ''); qs.set('X-Plex-Client-Identifier', 'goatmediastackarr-player-' + t.session);
    return `${base}/video/:/transcode/universal/${rest}?${qs}`;
  }
  const id = encodeURIComponent(t.key);
  if (rest === 'master.m3u8') return `${base}/Videos/${id}/master.m3u8?MediaSourceId=${id}&VideoCodec=h264&AudioCodec=aac&AudioChannels=2&MaxStreamingBitrate=${Q.kbps * 1000}&MaxWidth=${Q.w}&MaxHeight=${Q.h}&SegmentContainer=ts&StartTimeTicks=${(t.from || 0) * 1e7}&PlaySessionId=${t.session}&DeviceId=goatmediastackarr-player${t.audio != null ? '&AudioStreamIndex=' + t.audio : ''}${t.sub != null ? '&SubtitleStreamIndex=' + t.sub + '&SubtitleMethod=Encode' : ''}&api_key=${encodeURIComponent(sv.apiKey || '')}`;
  qs.set('api_key', sv.apiKey || '');
  return `${base}/Videos/${id}/${rest}?${qs}`;
}
// Playlists: links to Plex or Jellyfin become links under the ticket; keys in them are taken out.
function playRewrite(text, sv, t, prefix) {
  const base = sv.url.replace(/\/+$/, ''), path = sv.type === 'plex' ? '/video/:/transcode/universal/' : `/Videos/${encodeURIComponent(t.key)}/`;
  // Full addresses, ones without the scheme, and ones from the server's root all become ones under the ticket.
  return text.split(base + path).join(prefix).split(base.replace(/^https?:/, '') + path).join(prefix)
    .replace(/^\/(video\/:\/transcode\/universal|Videos\/[^/\s]+)\//gm, prefix).replace(/(URI=")\/(video\/:\/transcode\/universal|Videos\/[^/\s"]+)\//g, '$1' + prefix)
    .replace(/([?&])(X-Plex-Token|api_key|ApiKey)=[^&\s"]*/gi, '$1').replace(/[?&](?=\s|$|")/g, '');
}
/** This person's own account on a Jellyfin or Emby (by their name there), or null. */
async function jfUserOf(sv, u) {
  const names = partyNames(u);
  return ((await (await jfGet(sv, '/Users')).json()) || []).find(x => names.includes(String(x.Name || '').trim().toLowerCase())) || null;
}
/** Whether this person may take the title away: their app access, their libraries; never for kids or limited profiles. */
async function offlineMay(u, sv, key) {
  if (u.role === 'admin') return true;
  if (u.kids || (u.plexRules && Object.values(u.plexRules).some(l => (l || []).length))) return false;
  if (sv.type === 'plex') {
    if (!libLimited(u)) return true;
    const md = ((((await plexGet(sv, '/library/metadata/' + encodeURIComponent(key))).MediaContainer) || {}).Metadata || [])[0];
    return !!md && ((u.plexLibs || {}).mine || []).map(String).includes(String(md.librarySectionID));
  }
  const names = partyNames(u), ju = ((await (await jfGet(sv, '/Users')).json()) || []).find(x => names.includes(String(x.Name || '').trim().toLowerCase()));
  return !!ju && (await jfGet(sv, `/Users/${ju.Id}/Items/${encodeURIComponent(key)}`)).ok;
}
/** Where Plex or Jellyfin hands out the file: the original, or a copy made smaller as it is read. */
async function offlineSource(sv, key, q) {
  const base = sv.url.replace(/\/+$/, ''), Q = OFF_Q[q];
  if (sv.type === 'plex') {
    const tok = encodeURIComponent(sv.apiKey || '');
    if (!Q) {
      const md = ((((await plexGet(sv, '/library/metadata/' + encodeURIComponent(key))).MediaContainer) || {}).Metadata || [])[0];
      const part = md && md.Media && md.Media[0] && md.Media[0].Part && md.Media[0].Part[0];
      if (!part) throw new Error('Plex has no file for that title');
      return { url: `${base}${part.key}?download=1&X-Plex-Token=${tok}`, ext: String(part.container || part.file && part.file.split('.').pop() || 'mkv').slice(0, 5) };
    }
    const ps = new URLSearchParams({ path: '/library/metadata/' + key, mediaIndex: '0', partIndex: '0', protocol: 'http', fastSeek: '1', directPlay: '0', directStream: '1', directStreamAudio: '1',
      videoQuality: '100', videoResolution: `${Q.w}x${Q.h}`, maxVideoBitrate: String(Q.kbps), subtitles: 'none', session: crypto.randomBytes(8).toString('hex'),
      'X-Plex-Client-Identifier': 'goatmediastackarr-offline', 'X-Plex-Product': 'GoatMediaStackarr', 'X-Plex-Platform': 'Android', 'X-Plex-Token': sv.apiKey || '' });
    return { url: `${base}/video/:/transcode/universal/start.mp4?${ps}`, ext: 'mp4', fallback: () => offlineSource(sv, key, 'orig') };
  }
  const k = encodeURIComponent(sv.apiKey || ''), id = encodeURIComponent(key);
  if (!Q) return { url: `${base}/Items/${id}/Download?api_key=${k}`, ext: 'mkv' };
  return { url: `${base}/Videos/${id}/stream.mp4?static=false&mediaSourceId=${id}&container=mp4&videoCodec=h264&audioCodec=aac&audioChannels=2&audioBitRate=160000&maxWidth=${Q.w}&maxHeight=${Q.h}&videoBitRate=${Q.kbps * 1000}&api_key=${k}`, ext: 'mp4' };
}
/** The next [n] episodes of a show this person has not watched yet: after the last one they watched, in order.
 *  Plex: from the server's watch history of their account (covers everyone); Jellyfin: their own account. */
async function nextUnwatched(u, sv, show, n) {
  const names = partyNames(u);
  if (sv.type === 'plex') {
    const leaves = ((((await plexGet(sv, `/library/metadata/${encodeURIComponent(show)}/allLeaves`)).MediaContainer) || {}).Metadata || [])
      .filter(x => x.type === 'episode').sort((a, b) => (a.parentIndex - b.parentIndex) || (a.index - b.index));
    const acc = ((((await plexGet(sv, '/accounts')).MediaContainer) || {}).Account || []).find(x => names.includes(String(x.name || '').trim().toLowerCase()) || (u.plex && String(x.id) === String(u.plex.id)));
    let seen = new Set();
    if (acc) {
      const h = (((await plexGet(sv, `/status/sessions/history/all?sort=viewedAt:desc&accountID=${encodeURIComponent(acc.id)}&X-Plex-Container-Start=0&X-Plex-Container-Size=500`)).MediaContainer) || {}).Metadata || [];
      seen = new Set(h.filter(x => x.type === 'episode').map(x => String(x.ratingKey)));
    } else if (u.role === 'admin') seen = new Set(leaves.filter(x => x.viewCount > 0).map(x => String(x.ratingKey)));
    let last = -1; leaves.forEach((x, i) => { if (seen.has(String(x.ratingKey))) last = i; });
    const title = (leaves[0] || {}).grandparentTitle || '';
    return { title, items: leaves.slice(last + 1).filter(x => !seen.has(String(x.ratingKey))).slice(0, n).map(x => ({ key: String(x.ratingKey), title, sub: `S${pad2(x.parentIndex)}E${pad2(x.index)} ${x.title || ''}`.trim() })) };
  }
  const ju = ((await (await jfGet(sv, '/Users')).json()) || []).find(x => names.includes(String(x.Name || '').trim().toLowerCase()));
  if (!ju) return { title: '', items: [] };
  const d = await (await jfGet(sv, `/Users/${ju.Id}/Items?ParentId=${encodeURIComponent(show)}&IncludeItemTypes=Episode&Recursive=true&SortBy=ParentIndexNumber,IndexNumber&SortOrder=Ascending&Fields=UserData&Limit=1000`)).json();
  const eps = (d.Items || []); let last = -1; eps.forEach((x, i) => { if ((x.UserData || {}).Played) last = i; });
  const title = (eps[0] || {}).SeriesName || '';
  return { title, items: eps.slice(last + 1).filter(x => !(x.UserData || {}).Played).slice(0, n).map(x => ({ key: x.Id, title, sub: `S${pad2(x.ParentIndexNumber)}E${pad2(x.IndexNumber)} ${x.Name || ''}`.trim() })) };
}
/** One title on Plex or Jellyfin for the app's title page: movie, show, season or episode, with its children. */
async function mediaItem(u, sv, key, want = '') {
  const no = (m, c = 403) => Object.assign(new Error(m), { code: c });
  const ep = (sn, en, t) => `S${pad2(sn)}E${pad2(en)}${t ? ' ' + t : ''}`;
  const out = { sid: sv.id, app: sv.type, appName: sv.name, key, kind: 'movie', title: '', sub: '', year: 0, summary: '', thumb: '', duration: 0, progress: 0, watched: false,
    genres: [], rating: '', studio: '', showKey: '', seasons: [], episodes: [], next: null, may: false, machine: '', server: '' };
  if (sv.type === 'plex') {
    const md = ((((await plexGet(sv, '/library/metadata/' + encodeURIComponent(key))).MediaContainer) || {}).Metadata || [])[0];
    if (!md) throw no('That title is no longer on Plex', 404);
    if (u.role !== 'admin') {
      if (libLimited(u) && !((u.plexLibs || {}).mine || []).map(String).includes(String(md.librarySectionID))) throw no('That title is not in your libraries');
      const top = md.type === 'episode' ? md.grandparentRatingKey : md.type === 'season' ? md.parentRatingKey : md.ratingKey;
      if ((u.kids || u.plexRules || ownNames(u)) && isHidden(u, await plexTags(sv, String(top)))) throw no('That title is not available to your profile');
    }
    const kind = ['movie', 'episode', 'show', 'season'].includes(md.type) ? md.type : 'movie';
    const own = u.role === 'admin';  // Plex's watched marks and resume points are the owner's account.
    Object.assign(out, { kind, year: +md.year || 0, summary: cut(md.summary || '', 2000), duration: Math.round((md.duration || 0) / 1000), genres: (md.Genre || []).map(x => x.tag).slice(0, 6),
      rating: String(md.contentRating || ''), studio: cut(md.studio || '', 80),
      progress: own && md.duration && md.viewOffset ? Math.min(1, md.viewOffset / md.duration) : 0, watched: own && md.viewCount > 0 });
    if (kind === 'episode') Object.assign(out, { title: md.grandparentTitle || '', sub: ep(md.parentIndex, md.index, md.title), thumb: md.thumb || md.grandparentThumb || '', showKey: String(md.grandparentRatingKey || '') });
    else if (kind === 'season') Object.assign(out, { title: md.parentTitle || '', sub: md.title || 'Season ' + md.index, thumb: md.thumb || md.parentThumb || '', showKey: String(md.parentRatingKey || '') });
    else Object.assign(out, { title: md.title || '', sub: kind === 'movie' ? String(md.year || '') : `${md.childCount || 0} season${md.childCount === 1 ? '' : 's'}`, thumb: md.thumb || '' });
    const kids = async k => ((((await plexGet(sv, `/library/metadata/${encodeURIComponent(k)}/children`)).MediaContainer) || {}).Metadata || []);
    if (kind === 'show') out.seasons = (await kids(key)).filter(x => x.type === 'season').map(x => ({ key: String(x.ratingKey), title: x.title || 'Season ' + x.index, n: +x.leafCount || 0, left: own ? Math.max(0, (x.leafCount || 0) - (x.viewedLeafCount || 0)) : null }));
    const seasonKey = kind === 'season' ? key : kind === 'show' ? (q => q && q.key)(out.seasons.find(x => x.key === want) || out.seasons.find(x => x.left) || out.seasons[0]) : '';
    if (seasonKey) { out.season = seasonKey; out.episodes = (await kids(seasonKey)).filter(x => x.type === 'episode').map(x => ({ key: String(x.ratingKey), title: out.title, sub: ep(x.parentIndex, x.index, x.title), thumb: x.thumb || '',
      duration: Math.round((x.duration || 0) / 1000), progress: own && x.duration && x.viewOffset ? Math.min(1, x.viewOffset / x.duration) : 0, watched: own && x.viewCount > 0 })); }
    if (kind === 'show' || kind === 'season') { const n = await nextUnwatched(u, sv, out.showKey || key, 1).catch(() => ({ items: [] })); out.next = n.items[0] || null; }
    if (!plexMidSet[sv.id]) try { plexMidSet[sv.id] = ((((await plexGet(sv, '/identity')).MediaContainer) || {}).machineIdentifier) || ''; } catch {}
    out.machine = plexMidSet[sv.id] || '';
  } else {
    const names = partyNames(u), ju = ((await (await jfGet(sv, '/Users')).json()) || []).find(x => names.includes(String(x.Name || '').trim().toLowerCase()));
    if (!ju && u.role !== 'admin') throw no('Your profile has no account on Jellyfin with the same name');
    const get = async pth => (await jfGet(sv, pth)).json();
    const md = ju ? await get(`/Users/${ju.Id}/Items/${encodeURIComponent(key)}`).catch(() => null) : (((await get(`/Items?Ids=${encodeURIComponent(key)}&Fields=Overview,Genres,Studios`)).Items) || [])[0];
    if (!md || !md.Id) throw no('That title is not available to your profile', 404);
    const ud = md.UserData || {}, kind = md.Type === 'Episode' ? 'episode' : md.Type === 'Series' ? 'show' : md.Type === 'Season' ? 'season' : 'movie';
    Object.assign(out, { kind, year: +md.ProductionYear || 0, summary: cut(md.Overview || '', 2000), duration: Math.round((md.RunTimeTicks || 0) / 1e7), genres: (md.Genres || []).slice(0, 6),
      rating: String(md.OfficialRating || ''), studio: cut(((md.Studios || [])[0] || {}).Name || '', 80), progress: Math.min(1, (ud.PlayedPercentage || 0) / 100), watched: !!ud.Played, server: md.ServerId || '' });
    if (kind === 'episode') Object.assign(out, { title: md.SeriesName || '', sub: ep(md.ParentIndexNumber, md.IndexNumber, md.Name), thumb: md.Id, showKey: md.SeriesId || '' });
    else if (kind === 'season') Object.assign(out, { title: md.SeriesName || '', sub: md.Name || '', thumb: md.SeriesId || md.Id, showKey: md.SeriesId || '' });
    else Object.assign(out, { title: md.Name || '', sub: String(md.ProductionYear || ''), thumb: md.Id });
    const uq = ju ? `&UserId=${ju.Id}` : '';
    if (kind === 'show') out.seasons = (((await get(`/Shows/${encodeURIComponent(key)}/Seasons?Fields=ChildCount${uq}`)).Items) || []).map(x => ({ key: x.Id, title: x.Name || '', n: +x.ChildCount || 0, left: x.UserData ? +x.UserData.UnplayedItemCount || 0 : null }));
    const seasonKey = kind === 'season' ? key : kind === 'show' ? (q => q && q.key)(out.seasons.find(x => x.key === want) || out.seasons.find(x => x.left) || out.seasons[0]) : '';
    if (seasonKey) { out.season = seasonKey; out.episodes = (((await get(`/Shows/${encodeURIComponent(out.showKey || key)}/Episodes?SeasonId=${encodeURIComponent(seasonKey)}&Fields=RunTimeTicks${uq}`)).Items) || []).map(x => ({ key: x.Id, title: out.title,
      sub: ep(x.ParentIndexNumber, x.IndexNumber, x.Name), thumb: x.Id, duration: Math.round((x.RunTimeTicks || 0) / 1e7), progress: Math.min(1, ((x.UserData || {}).PlayedPercentage || 0) / 100), watched: !!(x.UserData || {}).Played })); }
    if (kind === 'show' || kind === 'season') { const n = await nextUnwatched(u, sv, out.showKey || key, 1).catch(() => ({ items: [] })); out.next = n.items[0] || null; }
  }
  out.title = cut(out.title, 120); out.sub = cut(out.sub, 160);
  out.may = await offlineMay(u, sv, out.kind === 'show' || out.kind === 'season' ? (out.next ? out.next.key : key) : key).catch(() => false);
  grant(u, sv.id, [out.thumb, ...out.episodes.map(x => x.thumb)].filter(Boolean));
  return out;
}
/** Plex's own ID for each server, for "Open in Plex". */
const plexMidSet = {};
// The episode before and after [key] in its show (for the player's previous and next buttons); null for a movie.
async function episodeSiblings(sv, key) {
  const pick = (list, i, map) => ({ prev: i > 0 ? map(list[i - 1]) : null, next: i >= 0 && i < list.length - 1 ? map(list[i + 1]) : null });
  if (sv.type === 'plex') {
    const it = ((((await plexGet(sv, '/library/metadata/' + encodeURIComponent(key))).MediaContainer) || {}).Metadata || [])[0];
    if (!it || it.type !== 'episode' || !it.grandparentRatingKey) return { prev: null, next: null };
    const leaves = ((((await plexGet(sv, `/library/metadata/${encodeURIComponent(it.grandparentRatingKey)}/allLeaves`)).MediaContainer) || {}).Metadata || [])
      .filter(x => x.type === 'episode').sort((a, b) => (a.parentIndex - b.parentIndex) || (a.index - b.index));
    const title = it.grandparentTitle || '';
    return pick(leaves, leaves.findIndex(x => String(x.ratingKey) === String(key)), x => ({ key: String(x.ratingKey), title, sub: `S${pad2(x.parentIndex)}E${pad2(x.index)} ${x.title || ''}`.trim() }));
  }
  const it = (((await (await jfGet(sv, `/Items?Ids=${encodeURIComponent(key)}&Fields=SeriesId`)).json()).Items) || [])[0];
  if (!it || it.Type !== 'Episode' || !it.SeriesId) return { prev: null, next: null };
  const eps = ((await (await jfGet(sv, `/Shows/${encodeURIComponent(it.SeriesId)}/Episodes?Fields=SeriesName`)).json()).Items || [])
    .filter(x => x.ParentIndexNumber != null).sort((a, b) => (a.ParentIndexNumber - b.ParentIndexNumber) || ((a.IndexNumber || 0) - (b.IndexNumber || 0)));
  const title = it.SeriesName || '';
  return pick(eps, eps.findIndex(x => x.Id === key), x => ({ key: x.Id, title, sub: `S${pad2(x.ParentIndexNumber)}E${pad2(x.IndexNumber)} ${x.Name || ''}`.trim() }));
}
const binPub = e => ({ id: e.id, kind: e.kind, name: e.name, by: e.by || '', app: e.app || '', at: e.at, size: e.size, until: e.at + binDays() * 864e5,
  files: e.items.length, where: e.items.length ? cut(e.items[0].from, 400) : '' });

const rssFlat = (node, base, out) => {
  for (const [k, v] of Object.entries(node || {})) {
    const pth = base ? base + '\\' + k : k;
    if (v && typeof v === 'object' && (typeof v.url === 'string' || 'uid' in v)) out.push({ path: pth, name: k, url: v.url, error: v.hasError, articles: v.articles || [] });
    else if (v && typeof v === 'object') rssFlat(v, pth, out);
  }
  return out;
};
const RSSB = require('./lib/rssbody');
// What an article is about (poster and plot), from Radarr's or Sonarr's own search: for feeds that send no picture.
const rssAboutC = new Map();
async function rssAbout(name) {
  const rel = RSSB.release(name); if (!rel || !rel.title) return null;
  const key = (rel.tv ? 't' : 'm') + '|' + rel.title.toLowerCase() + '|' + rel.year, was = rssAboutC.get(key);
  if (was && Date.now() - was.at < DAY) return was.v;
  let v = null, asked = false;
  for (const sv of db.services.filter(x => x.type === (rel.tv ? 'sonarr' : 'radarr'))) {
    try {
      const x = RSSB.pick(rel, await ext(sv, `/api/v3/${rel.tv ? 'series' : 'movie'}/lookup?term=${encodeURIComponent(rel.title)}`)); asked = true; if (!x) continue;
      const img = (x.images || []).find(i => i.coverType === 'poster') || {}, pic = String(img.remoteUrl || x.remotePoster || '');
      v = { tv: rel.tv, tmdb: +x.tmdbId || 0, title: cut(x.title, 200), year: +x.year || 0, overview: cut(x.overview || '', 1500), poster: /^(https:|data:image\/)/.test(pic) ? pic : '', genres: (x.genres || []).slice(0, 4).map(g => cut(g, 40)) }; break;
    } catch {}
  }
  if (asked) { if (rssAboutC.size > 500) rssAboutC.clear(); rssAboutC.set(key, { at: Date.now(), v }); }
  return v;
}
const rssItems = async s => rssFlat(await qb(s, '/api/v2/rss/items?withData=true'), '', []);
const ruleDef = x => ({ enabled: !!x.enabled, mustContain: cut(x.mustContain, 500), mustNotContain: cut(x.mustNotContain, 500), useRegex: !!x.useRegex,
  episodeFilter: cut(x.episodeFilter, 200), smartFilter: !!x.smartFilter, affectedFeeds: (Array.isArray(x.affectedFeeds) ? x.affectedFeeds : []).filter(u => typeof u === 'string').slice(0, 100),
  savePath: cut(x.savePath, 500), assignedCategory: cut(x.assignedCategory, 200), ignoreDays: Math.max(0, +x.ignoreDays || 0), addPaused: x.addPaused === true ? true : null,
  ...(x.torrentContentLayout ? { torrentContentLayout: cut(x.torrentContentLayout, 40) } : {}), ...(x.lastMatch ? { lastMatch: cut(x.lastMatch, 60) } : {}),
  ...(Array.isArray(x.previouslyMatchedEpisodes) ? { previouslyMatchedEpisodes: x.previouslyMatchedEpisodes.slice(0, 2000).map(e => cut(e, 60)) } : {}) });
// What an alert channel can be told about. Each channel has its own list (like Tautulli's notification agents).
const ALERT_EVENTS = AL.KEYS, ALERT_QUIET = ['finished', 'grabbed', 'available', 'playStart', 'playStop', 'playPause', 'playResume', 'watched', 'transcode', 'newDevice', 'recentlyAdded'];
// A channel saved before channels had their own list gets what the old shared switches said.
const chanEvents = c => Array.isArray(c.events) ? c.events : (a => ALERT_EVENTS.filter(k => k === 'reports' || k === 'streamLimit' ? a[k] !== false : k === 'weekly' || k === 'kidsWeek' || k === 'update' || k === 'appUpdates' || k === 'backup' || k === 'healed' || k === 'importFailed' ? true : !!a[k]))(db.alerts || {});
// Sends one trigger to every channel that has it ticked and whose conditions hold, each in its own words.
// params fill the {parameters} of the channel's text (see lib/alerts.js); title and body are {subject} and {message}.
const alertParams = (kind, title, body, params = {}) => { const d = new Date();
  return { subject: title, message: body, event: (AL.EVENTS[kind] || {}).name || kind, app_name: 'GoatMediaStackarr', datestamp: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), timestamp: d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), ...params }; };
const alertWants = kind => ((db.alerts || {}).channels || []).some(c => !channels.problem(c) && chanEvents(c).includes(kind));
// ---- Quiet hours: at night nothing pings except what cannot wait. For each person (their phone and browsers: only
// problems come through, the rest waits silently in the bell) and for the alert channels (Settings → Alerts: what is
// not urgent is held, then sent as one message when the quiet hours end). Times are the server's own clock.
const QUIET_URGENT = ['offline', 'vpn', 'disk', 'backup', 'logErrors', 'diskFill'];
function quietNow(q, d = new Date()) {
  if (!q || !q.on) return false;
  const f = hm(q.from), t = hm(q.to), n = d.getHours() * 60 + d.getMinutes();
  if (f == null || t == null || f === t) return false;
  return f < t ? n >= f && n < t : n >= f || n < t;
}
const quietClean = (b, urgentToo) => {
  const o = { on: !!b.on, from: hm(b.from) != null ? String(b.from).padStart(5, '0') : '23:00', to: hm(b.to) != null ? String(b.to).padStart(5, '0') : '08:00' };
  if (urgentToo) o.urgent = Array.isArray(b.urgent) ? ALERT_EVENTS.filter(k => b.urgent.includes(k)) : QUIET_URGENT.slice();
  return o;
};
// When the quiet hours are over: what was held goes out as one message on each channel that wanted it.
async function quietFlush() {
  const held = db.quietHeld || [], q = (db.alerts || {}).quiet;
  if (!held.length || quietNow(q)) return;
  db.quietHeld = []; save();
  for (const c of ((db.alerts || {}).channels || []).filter(c => !channels.problem(c))) {
    const mine = held.filter(x => chanEvents(c).includes(x.kind) && AL.condsOk(c, x.pr || {}));
    if (!mine.length) continue;
    const lines = mine.slice(-40).map(x => `• ${new Date(x.at).toTimeString().slice(0, 5)} ${x.title}`).join('\n') + (mine.length > 40 ? `\n…and ${mine.length - 40} more` : '');
    await channels.send(c, `While it was quiet: ${mine.length} alert${mine.length === 1 ? '' : 's'}`, lines).catch(() => {});
  }
}
async function notify(kind, title, body, html, params) {
  const list = ((db.alerts || {}).channels || []).filter(c => !channels.problem(c) && chanEvents(c).includes(kind));
  if (!list.length) return false;
  const pr = alertParams(kind, title, body, params), go = list.filter(c => AL.condsOk(c, pr));
  if (!go.length) return false;
  const q = (db.alerts || {}).quiet;
  if (quietNow(q) && !(q.urgent || QUIET_URGENT).includes(kind)) {
    const h = db.quietHeld || (db.quietHeld = []);
    h.push({ kind, title: cut(String(title), 200), at: Date.now(), pr }); if (h.length > 300) h.splice(0, h.length - 300); save();
    return true;
  }
  const res = await Promise.allSettled(go.map(c => { const m = AL.message(c, kind, pr); return channels.send(c, m.subject, m.body, m.custom ? undefined : html); }));
  const bad = res.filter(x => x.status === 'rejected');
  if (bad.length === res.length) throw bad[0].reason;
  return true;
}
// Playback triggers, from the same look at Plex and Jellyfin that counts streaming: started, stopped, paused,
// resumed, watched (90%), changed to transcoding, and the first time someone uses a device.
const playState = {};
function playWatch(s, list) {
  const want = k => alertWants(k), seen = new Set(), now = Date.now();
  const devs = db.devices || (db.devices = { _seeded: false });
  for (const x of list) {
    if (!x.id) continue;
    const k = s.id + ':' + x.id, p = AL.playParams(x, s.name), old = playState[k], st = x.state === 'paused' ? 'paused' : 'playing'; seen.add(k);
    const send = (ev, t) => { if (want(ev)) notify(ev, t, '', undefined, p).catch(() => {}); };
    if (!old) send('playStart', `${p.user} started ${p.full_title}`);
    else {
      if (old.st !== st) send(st === 'paused' ? 'playPause' : 'playResume', `${p.user} ${st === 'paused' ? 'paused' : 'resumed'} ${p.full_title}`);
      if (old.dec !== 'transcode' && x.decision === 'transcode') send('transcode', `${p.user} is transcoding ${p.full_title}`);
    }
    const w = (old && old.w) || (x.progress >= 0.9 && (send('watched', `${p.user} watched ${p.full_title}`), true));
    playState[k] = { st, dec: x.decision, w, p, at: now };
    const dk = String(p.user).toLowerCase() + '|' + String(p.player).toLowerCase();
    if (p.user && p.player && !devs[dk]) { devs[dk] = now; if (devs._seeded) send('newDevice', `New device for ${p.user}`); save(); }
  }
  for (const k of Object.keys(playState)) if (k.startsWith(s.id + ':') && !seen.has(k)) {
    const o = playState[k]; delete playState[k];
    if (alertWants('playStop')) notify('playStop', `${o.p.user} stopped ${o.p.full_title}`, '', undefined, o.p).catch(() => {});
  }
  if (!devs._seeded) { devs._seeded = true; save(); }
}
// Recently added: new titles in Plex or Jellyfin since the last look. The first look only notes where things stand.
async function recentWatch() {
  const alert = alertWants('recentlyAdded'), toDc = dcOn('news'); if (!alert && !toDc) return;
  const news = [];
  const at = db.settings.recentAt || (db.settings.recentAt = {});
  for (const s of db.services.filter(isMS)) { try {
    let items;
    if (s.type === 'plex') items = ((await plexGet(s, '/library/recentlyAdded?X-Plex-Container-Start=0&X-Plex-Container-Size=40')).MediaContainer || {}).Metadata || [];
    else items = (((await (await jfGet(s, '/Items?SortBy=DateCreated&SortOrder=Descending&Recursive=true&IncludeItemTypes=Movie,Episode&Limit=40&Fields=DateCreated,Overview')).json()) || {}).Items || [])
      .map(x => ({ type: x.Type === 'Episode' ? 'episode' : 'movie', title: x.Name, grandparentTitle: x.SeriesName, parentIndex: x.ParentIndexNumber, index: x.IndexNumber, year: x.ProductionYear, addedAt: Date.parse(x.DateCreated) / 1000, summary: x.Overview, librarySectionTitle: '' }));
    const t = x => (+x.addedAt || 0) * 1000, top = Math.max(0, ...items.map(t));
    if (at[s.id] == null) { at[s.id] = top || Date.now(); save(); continue; }
    const fresh = items.filter(x => t(x) > at[s.id] && ['movie', 'episode', 'season', 'show'].includes(x.type)).sort((a, b) => t(a) - t(b)).slice(-10);
    for (const x of fresh) {
      const ep = x.type === 'episode', show = ep ? x.grandparentTitle : x.type === 'season' ? x.parentTitle : '';
      const full = ep ? `${show} S${pad2(x.parentIndex)}E${pad2(x.index)} ${x.title}` : x.type === 'season' ? `${show} ${x.title}` : x.title;
      const p = { title: x.title || '', full_title: full, year: x.year || '', media_type: x.type, show_name: show || '', library: x.librarySectionTitle || '', summary: cut(x.summary, 400), server: s.name };
      if (alert) notify('recentlyAdded', 'Added: ' + full, '', undefined, p).catch(() => {});
      if (toDc) news.push({ s, x, show, ep: ep || x.type === 'season' });
    }
    if (top > at[s.id]) { at[s.id] = top; save(); }
  } catch {} }
  if (news.length) await dcNews(news).catch(e => console.log('[bots] Discord news: ' + e.message));
}
// New arrivals in #new-on-plex: a movie gets its own post, a show's new episodes one post together, with the poster.
async function dcNews(list) {
  const groups = new Map();
  for (const n of list) { const k = n.ep ? 'show:' + n.s.id + ':' + n.show : 'movie:' + n.s.id + ':' + (n.x.ratingKey || n.x.title); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n); }
  for (const g of [...groups.values()].slice(0, 8)) {
    const f = g[0], x = f.x, pics = f.ep ? (x.grandparentThumb || x.parentThumb || x.thumb) : x.thumb;
    let pic = null;
    if (f.s.type === 'plex' && pics) try { const r = await fetch(f.s.url.replace(/\/+$/, '') + pics, { headers: { 'X-Plex-Token': f.s.apiKey }, signal: AbortSignal.timeout(15000) }); if (r.ok) { const b = Buffer.from(await r.arrayBuffer()); if (b.length < 7e6) pic = b; } } catch {}
    const eps = g.filter(n => n.x.type === 'episode').map(n => `S${pad2(n.x.parentIndex)}E${pad2(n.x.index)}${n.x.title ? ' ' + n.x.title : ''}`);
    const e = f.ep
      ? { title: cut(f.show, 240), description: cut(eps.length ? (eps.length > 1 ? `${eps.length} new episodes:\n` : 'New episode: ') + eps.slice(0, 12).join('\n') + (eps.length > 12 ? `\n…and ${eps.length - 12} more` : '') : 'New season', 1500), color: 0x3ecf8e }
      : { title: cut(x.title + (x.year ? ` (${x.year})` : ''), 240), description: cut(x.summary || '', 400), color: 0x5b8cff };
    if (x.librarySectionTitle) e.footer = { text: x.librarySectionTitle };
    await dcPost('news', '', [e], pic);
  }
}
async function ext(s, path, opt = {}) {
  const r = await fetch(s.url.replace(/\/+$/, '') + path, { signal: AbortSignal.timeout(15000), ...opt, headers: { 'X-Api-Key': s.apiKey, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error((Array.isArray(d) && d[0] && d[0].errorMessage) || (d && d.message) || 'Request failed (' + r.status + ')');
  return d;
}
// ---------- cross-seed: asked to look for a torrent on the other trackers the moment it finishes in qBittorrent (its
// own schedule only searches once a day, and leaves single episodes out), and on demand from Downloads.
const csKeyFile = () => path.join(process.env.GOAT_CONFIG_DIR || '/config', 'cross-seed', 'goat-api-key');
const csOn = () => fs.existsSync(csKeyFile());
// The trackers cross-seed has paused (after an error, or "too many requests"), read from its own database: it keeps
// them out of every search until then, and says so only in its detailed log.
function csPaused(now = Date.now()) {
  const f = process.env.CROSSSEED_DB || '/config/cross-seed/cross-seed.db';
  if (!fs.existsSync(f)) return [];
  let d; try {
    const { DatabaseSync } = require('node:sqlite'); d = new DatabaseSync(f, { readOnly: true });
    const cols = new Set(d.prepare('PRAGMA table_info(indexer)').all().map(c => c.name));
    if (!cols.has('status')) return [];
    return d.prepare(`SELECT url, ${cols.has('name') ? 'name' : 'NULL AS name'}, status, retry_after FROM indexer WHERE active = 1 AND status IS NOT NULL AND status != 'OK' AND retry_after > ?`).all(now)
      .map(r => ({ url: String(r.url || ''), name: r.name || '', status: r.status, until: +r.retry_after, ix: (/\/(\d+)\/api\b/.exec(String(r.url || '')) || [])[1] || '' }));
  } catch { return []; } finally { try { d && d.close(); } catch {} }
}
async function crossSeedAsk(hash, now = false) {
  let k; try { k = fs.readFileSync(csKeyFile(), 'utf8').trim(); } catch { return { ok: false, error: 'cross-seed is not running here. Switch on App: cross-seed in the container settings.' }; }
  if (!/^[a-f0-9]{40}$/i.test(String(hash || ''))) return { ok: false, error: 'Not a torrent' };
  try {
    const r = await fetch((process.env.CROSSSEED_URL || 'http://127.0.0.1:2468') + '/api/webhook', { method: 'POST', signal: AbortSignal.timeout(15000), headers: { 'X-Api-Key': k, 'Content-Type': 'application/json' },
      // Single episodes too (only this one torrent is searched), and on demand also ones searched lately or older ones.
      body: JSON.stringify({ infoHash: hash.toLowerCase(), includeSingleEpisodes: true, ...(now ? { ignoreExcludeRecentSearch: true, ignoreExcludeOlder: true } : {}) }) });
    if (r.status === 204 || r.ok) return { ok: true };
    return { ok: false, error: r.status === 401 ? 'cross-seed did not accept its key; restart cross-seed on the Stack page' : cut(await r.text().catch(() => ''), 200) || 'cross-seed said ' + r.status };
  } catch (e) { return { ok: false, error: 'cross-seed is not answering (' + ((e.cause && e.cause.code) || e.message) + ')' }; }
}
// ---------- Replace cam copies: a movie that only has a cam, telesync, telecine or workprint copy loses that file a day
// (or as many as chosen) before its digital or Blu-ray release, and Radarr searches for a proper one, so the bad copy
// is gone and a good one comes in on release day. Off until turned on (Settings → Download rules).
const CAM_KINDS = { cam: 'Cam', telesync: 'Telesync', telecine: 'Telecine', workprint: 'Workprint' };
const CAM_WHY = { cam: 'filmed in a cinema, with poor picture and sound', telesync: 'filmed in a cinema, with poor picture', telecine: 'copied from a cinema film reel, not the final quality', workprint: 'an unfinished version of the film' };
const camCfg = () => ({ on: false, days: 1, kinds: ['cam', 'telesync', 'telecine'], search: true, ...(db.settings.cam || {}) });
// What kind of copy a Radarr file is (cam, telesync…), from its quality's source or name, or '' for a proper one.
const camKind = f => { const q = (f && f.quality && f.quality.quality) || {}, v = String(q.source || q.name || '').toLowerCase().replace(/[^a-z]/g, '');
  return v.includes('telesync') || v === 'ts' ? 'telesync' : v.includes('telecine') || v === 'tc' ? 'telecine' : v.includes('workprint') ? 'workprint' : v.includes('cam') ? 'cam' : ''; };
// The first day it comes out at home: digital or Blu-ray, whichever is first.
const homeRelease = mv => { const t = [mv.digitalRelease, mv.physicalRelease].map(x => Date.parse(x || '')).filter(x => !isNaN(x)); return t.length ? Math.min(...t) : null; };
async function camList(c = camCfg()) {
  const out = [];
  for (const sv of db.services.filter(x => x.type === 'radarr')) {
    let l; try { l = await ext(sv, '/api/v3/movie'); } catch { continue; }
    for (const mv of Array.isArray(l) ? l : []) {
      const k = mv.hasFile && camKind(mv.movieFile); if (!k || !c.kinds.includes(k)) continue;
      const rel = homeRelease(mv);
      out.push({ sid: sv.id, app: sv.name, id: mv.id, tmdbId: mv.tmdbId, fileId: mv.movieFile.id, title: mv.title + (mv.year ? ` (${mv.year})` : ''), kind: k, release: rel, removeAt: rel == null ? null : rel - c.days * DAY, monitored: mv.monitored !== false });
    }
  }
  return out.sort((a, b) => (a.removeAt ?? Infinity) - (b.removeAt ?? Infinity));
}
// Tells everyone who can watch (not kids profiles) why the movie is gone for now, in a few words; whoever requested it
// is told it is their request. In the bell, on the phone and in the browser.
function camTell(x) {
  const day = new Date(x.release).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  const asked = new Set((db.requests || []).filter(r => r.mediaType === 'movie' && x.tmdbId && +r.mediaId === +x.tmdbId).map(r => r.uid));
  for (const u of db.users.filter(u => !u.kids)) {
    const mine = asked.has(u.id);
    feed(u.id, 'reqstatus', `${x.title} is being replaced with a better copy`,
      `${mine ? 'The movie you asked for' : 'It'} was only there as a ${CAM_KINDS[x.kind].toLowerCase()} copy (${CAM_WHY[x.kind]}). It comes out digitally or on Blu-ray on ${day}, so that copy was removed and a proper one is being looked for. It will be back in the library soon after.`, 'library');
  }
}
// ---- Season packs: a season that has finished airing and is missing several episodes is searched as a whole season,
// so Sonarr takes one season pack instead of each episode on its own (fewer torrents, and easier to seed).
const packCfg = () => ({ on: false, min: 3, ...(db.settings.packs || {}) });
/** The seasons that should be searched as a pack: monitored, every episode aired, at least [min] missing. */
function packSeasons(series, min) {
  const out = [];
  for (const sr of series || []) {
    if (!sr.monitored) continue;
    for (const se of sr.seasons || []) {
      const st = se.statistics || {}, aired = +st.episodeCount || 0, have = +st.episodeFileCount || 0, total = +st.totalEpisodeCount || 0;
      if (!se.monitored || se.seasonNumber < 1 || st.nextAiring || !total || aired < total) continue;
      if (aired - have >= Math.max(1, min)) out.push({ seriesId: sr.id, title: sr.title, season: se.seasonNumber, missing: aired - have, of: aired });
    }
  }
  return out;
}
async function packTick() {
  const c = packCfg(); if (!c.on) return;
  const done = db.packDone || (db.packDone = {}), log = db.packLog || (db.packLog = []);
  for (const sv of db.services.filter(x => x.type === 'sonarr')) {
    let list; try { list = packSeasons(await ext(sv, '/api/v3/series'), c.min); } catch { continue; }
    // Not again within a week, and three tries at most: some seasons have no pack anywhere.
    for (const x of list.slice(0, 10)) {
      const k = `${sv.id}:${x.seriesId}:${x.season}`, d = done[k] || { n: 0, at: 0 };
      if (d.n >= 3 || Date.now() - d.at < 7 * 864e5) continue;
      try { await ext(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify({ name: 'SeasonSearch', seriesId: x.seriesId, seasonNumber: x.season }) }); } catch { continue; }
      done[k] = { n: d.n + 1, at: Date.now() };
      log.unshift({ at: Date.now(), app: sv.name, title: `${x.title} season ${x.season}`, missing: x.missing, of: x.of }); log.splice(30);
    }
  }
  save();
}
// ---- Maintenance window: a weekly (or daily) quiet time when the heavy jobs run together: backups, the library
// scans of Plex and Jellyfin, the duplicate scan and the season-pack search. Never while someone is watching: then
// they wait (until the window ends, and the next one).
const maintCfg = () => ({ on: false, day: 0, from: '03:00', to: '05:00', scans: true, dupes: true, ...(db.settings.maint || {}) });
/** The window now open, as { key, start, end }, or null. day 0–6 is that weekday (Sunday first), 7 every day. */
function maintNow(c = maintCfg(), d = new Date()) {
  if (!c.on) return null;
  const f = hm(c.from), t = hm(c.to); if (f == null || t == null || f === t) return null;
  const len = ((t - f + 1440) % 1440) * 60000;
  for (const back of [0, 1]) {
    const st = new Date(d); st.setDate(st.getDate() - back); st.setHours(Math.floor(f / 60), f % 60, 0, 0);
    if ((c.day === 7 || st.getDay() === +c.day) && d >= st && d < st.getTime() + len) return { key: st.toISOString().slice(0, 16), start: +st, end: st.getTime() + len };
  }
  return null;
}
// Asked of Plex and Jellyfin themselves (the live list is only kept while someone has the page open).
let watchSeen = { at: 0, v: false };
async function watchingNow() {
  if (Date.now() - watchSeen.at < 20000) return watchSeen.v;
  let v = false;
  for (const sv of db.services.filter(isMS)) { const l = await mediaSessions(sv).catch(() => null); if ((l || []).length) { v = true; break; } }
  watchSeen = { at: Date.now(), v }; return v;
}
/** Whether a scheduled heavy job may run now: always without a window; in the window and with nobody watching with one. */
const maintOk = async () => !maintCfg().on || (!!maintNow() && !(await watchingNow()));
async function maintTick() {
  const c = maintCfg(), w = maintNow(c); if (!w) return;
  const st = db.settings.maintState || (db.settings.maintState = {});
  if (st.key === w.key && st.done) return;
  if (await watchingNow()) { if (st.key !== w.key) { st.key = w.key; st.done = false; st.waited = true; save(); } return; }
  st.key = w.key; st.done = true; st.at = Date.now(); st.ran = []; save();
  if (c.scans) for (const sv of db.services.filter(isMS)) {
    try { if (isJF(sv)) await jfGet(sv, '/Library/Refresh', { method: 'POST' }); else await fetch(sv.url.replace(/\/+$/, '') + '/library/sections/all/refresh', { signal: AbortSignal.timeout(8000), headers: { 'X-Plex-Token': sv.apiKey || '' } });
      st.ran.push(`${sv.name}: library scan`); } catch {}
  }
  if (c.dupes && db.services.some(x => x.type === 'radarr' || x.type === 'sonarr')) { dupScan().catch(() => {}); st.ran.push('Duplicate copies: scan'); }
  if (packCfg().on) { await packTick().catch(() => {}); st.ran.push('Season packs: search'); }
  save();
}
// ---- Lists you follow: an IMDb, Trakt or Letterboxd list someone follows; what is new on it is requested for them
// (through Seerr, with the same approval as their own requests), at most so many a week.
const FOLLOW_UA = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Accept-Language': 'en' };
const followList = () => (db.follows = Array.isArray(db.follows) ? db.follows : []);
/** What a list address is: { kind, url } (the page to read), or null. */
function followKind(raw) {
  let u; try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = u.hostname.replace(/^(www|m)\./, ''), pth = u.pathname.replace(/\/+$/, '');
  if (h === 'imdb.com' && /^\/(list\/ls\d+|user\/ur\d+\/watchlist)$/.test(pth)) return { kind: 'imdb', url: 'https://www.imdb.com' + pth + '/' };
  if (h === 'letterboxd.com' && /^\/[\w-]+\/(list\/[\w-]+|watchlist)$/.test(pth)) return { kind: 'letterboxd', url: 'https://letterboxd.com' + pth + '/' };
  if (h === 'trakt.tv' && /^\/users\/[\w.-]+\/(lists\/[\w-]+|watchlist)$/.test(pth)) return { kind: 'trakt', url: 'https://trakt.tv' + pth };
  return null;
}
// Tests point the list sites at a pretend server (FOLLOW_TEST_BASE).
const followUrl = u => process.env.FOLLOW_TEST_BASE ? u.replace(/^https:\/\/(www\.imdb\.com|letterboxd\.com|api\.trakt\.tv)/, (_, h) => process.env.FOLLOW_TEST_BASE + '/' + h) : u;
const followGet = async (url, json) => { url = followUrl(url); const r = await fetch(url, { headers: { ...FOLLOW_UA, ...(json || {}) }, signal: AbortSignal.timeout(20000), redirect: 'follow' }); if (!r.ok) throw new Error(`The list could not be read (${r.status})`); return json ? r.json() : r.text(); };
async function imdbToTmdb(imdb) {
  db.imdbMap = db.imdbMap || {}; if (db.imdbMap[imdb]) return db.imdbMap[imdb];
  let hit = null;
  if (listKeys().tmdb) hit = await lists.findImdb(imdb).catch(() => null);
  for (const sv of db.services.filter(x => x.type === 'radarr')) { if (hit) break; const x = await ext(sv, '/api/v3/movie/lookup/imdb?imdbId=' + imdb).catch(() => null); if (x && x.tmdbId) hit = { type: 'movie', id: x.tmdbId }; }
  for (const sv of db.services.filter(x => x.type === 'sonarr')) { if (hit) break; const l = await ext(sv, '/api/v3/series/lookup?term=' + encodeURIComponent('imdb:' + imdb)).catch(() => null); if (Array.isArray(l) && l[0] && l[0].tmdbId) hit = { type: 'tv', id: l[0].tmdbId }; }
  if (hit) db.imdbMap[imdb] = hit;
  return hit;
}
/** The titles on a list, newest first where the list says so: [{ type, id }] (TMDB), and its name. */
async function followRead(f) {
  const out = [], seen = new Set(), push = x => { const k = x.type + ':' + x.id; if (x.id > 0 && !seen.has(k)) { seen.add(k); out.push(x); } };
  let name = '';
  if (f.kind === 'imdb') {
    const html = await followGet(f.url);
    name = ((/<title>([^<]*)<\/title>/i.exec(html) || [])[1] || '').replace(/\s*-\s*IMDb\s*$/i, '').trim();
    const ids = [...new Set([...html.matchAll(/\/title\/(tt\d{6,10})/g)].map(m => m[1]))].slice(0, 250);
    for (const t of ids) { const h = await imdbToTmdb(t).catch(() => null); if (h) push(h); }
  } else if (f.kind === 'letterboxd') {
    db.lbMap = db.lbMap || {};
    for (let pg = 1; pg <= 5; pg++) {
      const html = await followGet(f.url + (pg > 1 ? `page/${pg}/` : ''));
      if (pg === 1) name = ((/<meta property="og:title" content="([^"]*)"/i.exec(html) || [])[1] || '').trim();
      const slugs = [...new Set([...html.matchAll(/data-(?:film|item)-slug="([\w-]+)"/g)].map(m => m[1]))];
      if (!slugs.length) break;
      for (const sl of slugs) {
        if (!db.lbMap[sl]) { try { const fh = await followGet(`https://letterboxd.com/film/${sl}/`), id = +((/data-tmdb-id="(\d+)"/.exec(fh) || [])[1] || 0), ty = (/data-tmdb-type="(\w+)"/.exec(fh) || [])[1] === 'tv' ? 'tv' : 'movie'; if (id) db.lbMap[sl] = { type: ty, id }; } catch {} }
        if (db.lbMap[sl]) push(db.lbMap[sl]);
      }
      if (out.length >= 250) break;
    }
  } else {
    const key = listKeys().trakt; if (!key) throw new Error('A Trakt list needs a Trakt client ID under Settings → Discover lists');
    const m = /\/users\/([\w.-]+)\/(?:lists\/([\w-]+)|watchlist)$/.exec(new URL(f.url).pathname);
    const api = m[2] ? `https://api.trakt.tv/users/${m[1]}/lists/${m[2]}/items?limit=250` : `https://api.trakt.tv/users/${m[1]}/watchlist?limit=250`;
    const items = await followGet(api, { 'Content-Type': 'application/json', 'trakt-api-version': '2', 'trakt-api-key': key });
    if (m[2]) { try { name = (await followGet(`https://api.trakt.tv/users/${m[1]}/lists/${m[2]}`, { 'trakt-api-version': '2', 'trakt-api-key': key })).name || ''; } catch {} } else name = `${m[1]}'s watchlist`;
    for (const x of Array.isArray(items) ? items : []) { const t = x.movie ? 'movie' : x.show ? 'tv' : ''; const id = t && +(((x.movie || x.show).ids || {}).tmdb || 0); if (t) push({ type: t, id }); }
  }
  return { name: cut(name, 120), items: out };
}
/** Asks for a title for [u], as their own request would (Seerr; approved for admins and those auto-approved). */
async function followRequest(u, f, it) {
  const s = db.services.find(x => x.type === 'seerr' && svcOk(u, x)); if (!s) throw new Error('Following a list needs Seerr');
  const d = await ext(s, `/api/v1/${it.type}/${it.id}`).catch(() => ({})) || {};
  const x = { id: uid(), sid: s.id, uid: u.id, user: u.name, mediaType: it.type, mediaId: it.id, title: cut(d.title || d.name || `${it.type} ${it.id}`, 200), year: String(d.releaseDate || d.firstAirDate || '').slice(0, 4),
    poster: d.posterPath ? 'https://image.tmdb.org/t/p/w342' + d.posterPath : '', status: 'pending', at: Date.now(), via: 'list', list: f.id };
  if (u.role === 'admin' || u.autoApprove) {
    const r = await ext(s, '/api/v1/request', { method: 'POST', body: JSON.stringify({ mediaType: x.mediaType, mediaId: x.mediaId, ...(x.mediaType === 'tv' ? { seasons: 'all' } : {}) }) });
    x.seerrId = r && r.id; x.status = 'approved'; x.stage = 'approved';
  } else feed('@admins', 'request', 'New request', `${u.name} asked for ${x.title} (from a list they follow)`, 'requests', x.id);
  seerrMedia.t = 0; db.requests.push(x);
  return x;
}
async function followSync(f, force) {
  const u = db.users.find(x => x.id === f.uid); if (!u || f.off) return;
  if (!force && Date.now() - (f.last || 0) < 6 * 3600e3) return;
  f.last = Date.now();
  try {
    const r = await followRead(f); if (r.name) f.name = r.name; f.count = r.items.length; f.error = '';
    f.seen = Array.isArray(f.seen) ? f.seen : [];
    const known = new Set(f.seen), idx = await libIndex().catch(() => null), week = Date.now() - 7 * 864e5;
    // The first time (unless asked for everything on it): only what is added from now on.
    if (!f.started) { f.started = true; if (f.fromNow !== false) { f.seen = r.items.map(x => x.type + ':' + x.id).slice(0, 2000); save(); return; } }
    let made = db.requests.filter(x => x.list === f.id && x.at > week).length;
    for (const it of r.items) {
      const k = it.type + ':' + it.id; if (known.has(k)) continue;
      const have = idx && idx[it.type] && idx[it.type].get(it.id), asked = db.requests.some(x => x.mediaType === it.type && +x.mediaId === it.id && x.status !== 'declined');
      if (!have && !asked) { if (made >= f.perWeek) break; await followRequest(u, f, it); made++; }
      f.seen.push(k); known.add(k);
    }
    if (f.seen.length > 2000) f.seen = f.seen.slice(-2000);
  } catch (e) { f.error = cut(e.message, 200); }
  save();
}
async function followTick() { for (const f of followList()) await followSync(f).catch(() => {}); }
async function camTick() {
  const c = camCfg(); if (!c.on) return;
  const done = db.camDone || (db.camDone = {});
  for (const x of await camList(c)) {
    if (x.removeAt == null || Date.now() < x.removeAt) continue;
    const key = `${x.sid}:${x.id}:${x.fileId}`; if (done[key]) continue;
    const sv = db.services.find(y => y.id === x.sid); if (!sv) continue;
    try { await ext(sv, `/api/v3/moviefile/${x.fileId}`, { method: 'DELETE' }); } catch (e) { healNote('download', sv.name, x.title, `Could not remove the ${CAM_KINDS[x.kind].toLowerCase()} copy: ${e.message}`); done[key] = Date.now(); continue; }
    done[key] = Date.now();
    let searched = false;
    if (c.search) {
      if (!x.monitored) await ext(sv, '/api/v3/movie/editor', { method: 'PUT', body: JSON.stringify({ movieIds: [x.id], monitored: true }) }).catch(() => {});
      searched = await ext(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify({ name: 'MoviesSearch', movieIds: [x.id] }) }).then(() => true, () => false);
    }
    const when = new Date(x.release).toISOString().slice(0, 10);
    healNote('download', sv.name, x.title, `The ${CAM_KINDS[x.kind].toLowerCase()} copy was removed before its home release (${when})${searched ? ', and Radarr is searching for a proper one' : ''}.`);
    camTell(x);
    audit('GoatMediaStackarr', 'Removed a cam copy', x.title);
  }
  for (const k of Object.keys(done)) if (Date.now() - done[k] > 120 * DAY) delete done[k];
  save();
}
// ---------- Self-healing: downloads that are stuck or failed, and built-in apps that stop answering ----------
// Settings → Download rules → Fix problems by itself. Every fix is written to db.healLog and shown on the Health page.
const HEAL_MS = Math.max(200, +process.env.HEAL_MS || 300000), HEAL_HOUR = +process.env.HEAL_HOUR_MS || 3600e3;
// Downloads that stop moving are Stuck downloads' (Settings → Download rules): here only failed ones and the apps.
const healCfg = () => ({ on: true, failed: true, apps: true, hours: 24, ...(db.settings.heal || {}), stuck: false });
const healNote = (kind, app, title, what) => {
  db.healLog = [{ at: Date.now(), kind, app, title: String(title || '').slice(0, 200), what }, ...(db.healLog || [])].slice(0, 100); save();
  feed('@admins', 'info', kind === 'app' ? 'App restarted by itself' : 'Download fixed by itself', `${title}: ${what}`, 'health');
  notify('healed', kind === 'app' ? 'App restarted by itself' : 'Download fixed by itself', `${app}: ${title}: ${what}`).catch(() => {});
};
mon.heal = { seen: {}, restarts: {} };
async function heal() {
  const c = healCfg(); if (!c.on) return;
  const now = Date.now(), seen = mon.heal.seen, alive = new Set();
  let fixes = 0;
  // Downloads: what Sonarr, Radarr and Lidarr are waiting for. Removed, blocklisted and searched again (the app looks
  // for another release itself) when it failed, or when it has not moved for the set number of hours.
  if (c.stuck || c.failed) for (const sv of db.services.filter(x => ['sonarr', 'radarr', 'lidarr'].includes(x.type))) {
    const v = sv.type === 'lidarr' ? 'v1' : 'v3';
    let q; try { q = await ext(sv, `/api/${v}/queue?page=1&pageSize=200&includeUnknownSeriesItems=false`); } catch { continue; }
    for (const x of (q && q.records) || []) {
      const key = sv.id + ':' + (x.downloadId || x.id); alive.add(key);
      const s0 = seen[key] || (seen[key] = { left: x.sizeleft, at: now }); if (x.sizeleft !== s0.left) { s0.left = x.sizeleft; s0.at = now; }
      const msg = [x.errorMessage, ...((x.statusMessages || []).flatMap(m => m.messages || []))].filter(Boolean).join(' ');
      const failed = c.failed && (x.status === 'failed' || ['failed', 'failedPending'].includes(x.trackedDownloadState));
      const moving = ['downloading', 'warning', 'stalled', 'queued'].includes(String(x.status).toLowerCase()) && !/paused/i.test(x.status);
      const stuck = c.stuck && moving && x.trackedDownloadState !== 'importPending' && x.trackedDownloadState !== 'importing' && now - s0.at > c.hours * HEAL_HOUR;
      if (!failed && !stuck) continue;
      if (fixes >= 5) break;
      try {
        await ext(sv, `/api/${v}/queue/${x.id}?removeFromClient=true&blocklist=true&skipRedownload=false`, { method: 'DELETE' });
        fixes++; delete seen[key];
        healNote('download', sv.name, x.title, failed ? `the download failed${msg ? ' (' + msg.slice(0, 120) + ')' : ''}; removed, blocked and searching for another` : `no progress for ${c.hours} hours; removed, blocked and searching for another`);
      } catch (e) { console.log('[self-healing] could not fix', x.title, e.message); }
    }
  }
  for (const k of Object.keys(seen)) if (!alive.has(k)) delete seen[k];
  // Built-in apps: one that has not answered for four checks in a row is restarted, at most once in 30 minutes and
  // three times a day each. Apps stopped by hand on the Stack page are left alone.
  if (c.apps && GOAT_MANAGED) {
    const stopped = goatRead(path.join(GOAT_RUN, 'stopped.json')) || [];
    for (const sv of db.services.filter(x => x.managed && !stopped.includes(x.managed))) {
      // Only an app that worked since GoatMediaStackarr started (not one still busy with its first start).
      const st = mon.up[sv.id]; if (!st || !st.everOk || st.n < 4) continue;
      const r = mon.heal.restarts[sv.managed] || (mon.heal.restarts[sv.managed] = []);
      const recent = r.filter(t => now - t < 86400e3); mon.heal.restarts[sv.managed] = recent;
      if (recent.some(t => now - t < 1800e3) || recent.length >= 3) continue;
      recent.push(now);
      const x = await goatControl({ cmd: 'restart', engine: sv.managed });
      healNote('app', sv.name, sv.name, x.ok ? `it stopped answering, so it was restarted` : `it stopped answering; restarting it failed (${x.error || 'unknown'})`);
    }
  }
}
// ---------- What an invite can also do: share the owner's Plex libraries with the new person's Plex account (an invite
// from plex.tv to their email), and make them a Jellyfin account with the same name and password.
async function plexShareInvite(email, keys) {
  const s = db.services.find(x => x.type === 'plex' && x.apiKey); if (!s) throw new Error('No Plex server with a token');
  const ident = ((await plexGet(s, '/identity')).MediaContainer || {}).machineIdentifier; if (!ident) throw new Error('Plex did not say which server it is');
  const tv = PLEXTV(), hdr = { 'X-Plex-Token': s.apiKey, 'X-Plex-Client-Identifier': plexCid(), 'X-Plex-Product': 'GoatMediaStackarr' };
  // plex.tv numbers the libraries its own way: match them to the server's by key.
  const xml = await (await fetch(`${tv}/api/servers/${encodeURIComponent(ident)}`, { signal: AbortSignal.timeout(10000), headers: { ...hdr, Accept: 'application/xml' } })).text();
  const map = {}; for (const m of xml.matchAll(/<Section\b[^>]*>/g)) { const id = (/\bid="(\d+)"/.exec(m[0]) || [])[1], key = (/\bkey="(\d+)"/.exec(m[0]) || [])[1]; if (id && key) map[key] = +id; }
  const ids = (keys && keys.length ? keys : Object.keys(map)).map(k => map[k]).filter(Boolean);
  const r = await fetch(`${tv}/api/servers/${encodeURIComponent(ident)}/shared_servers`, { method: 'POST', signal: AbortSignal.timeout(15000), headers: { ...hdr, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ server_id: ident, shared_server: { library_section_ids: ids, invited_email: email }, sharing_settings: {} }) });
  if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error(r.status === 400 && /already/i.test(t) ? 'already shared with that account' : 'plex.tv answered ' + r.status); }
  return ids.length;
}
// ---------- Plex access by profile: each person you share Plex with gets the libraries, age ratings and labels of their
// profile (Kids, Teenager, Mature …), picked by their Discord role, by hand, or the Default one for everyone else.
const PA = require('./lib/plexaccess');
const paCfg = () => PA.cfgOf(db.settings.plexAccess);
const paState = () => db.plexAccessState || (db.plexAccessState = { applied: {}, log: [], people: [], at: 0 });
async function plexTvBase() {
  const s = plexCfg().s || db.services.find(x => x.type === 'plex' && x.apiKey); if (!s || !s.apiKey) throw new Error('Connect Plex first (Settings → Apps)');
  const ident = ((await plexGet(s, '/identity')).MediaContainer || {}).machineIdentifier; if (!ident) throw new Error('Plex did not say which server it is');
  const tv = PLEXTV(), hdr = { 'X-Plex-Token': s.apiKey, 'X-Plex-Client-Identifier': plexCid(), 'X-Plex-Product': 'GoatMediaStackarr' };
  return { s, ident, tv, hdr };
}
// The server's libraries: their keys, names and kinds, plex.tv's numbers for them, and every age rating in them.
async function paLibraries(b) {
  const dirs = (((await plexGet(b.s, '/library/sections')).MediaContainer || {}).Directory || []).map(d => ({ key: String(d.key), title: d.title, type: d.type })).filter(d => /^\d+$/.test(d.key));
  const xml = await (await fetch(`${b.tv}/api/servers/${encodeURIComponent(b.ident)}`, { signal: AbortSignal.timeout(10000), headers: { ...b.hdr, Accept: 'application/xml' } })).text();
  const map = {}; for (const m of xml.matchAll(/<Section\b[^>]*>/g)) { const id = (/\bid="(\d+)"/.exec(m[0]) || [])[1], key = (/\bkey="(\d+)"/.exec(m[0]) || [])[1]; if (id && key) map[key] = +id; }
  const ratings = new Set();
  await Promise.all(dirs.filter(d => d.type === 'movie' || d.type === 'show').map(async d => { try { for (const r of (((await plexGet(b.s, `/library/sections/${d.key}/contentRating`)).MediaContainer || {}).Directory || [])) if (r.title) ratings.add(String(r.title)); } catch {} }));
  return { dirs, map, ratings: [...ratings] };
}
// Who is who: plex.tv friend → email → Discord member (from Membarr's list, or a profile's linked Discord) → roles.
function membarrAll() {
  try { const f = process.env.MEMBARR_DB || path.join(GOAT_CONFIG, 'membarr', 'app.db'); if (!fs.existsSync(f)) return [];
    const { DatabaseSync } = require('node:sqlite'), d = new DatabaseSync(f, { readOnly: true });
    try { return d.prepare('SELECT discord_username AS id, email FROM clients').all().map(r => ({ id: String(r.id), email: String(r.email || '').trim().toLowerCase() })).filter(r => r.email); } finally { d.close(); }
  } catch { return []; }
}
let paBusy = null;
async function plexAccessRun(opts = {}) {
  if (paBusy) return paBusy;
  paBusy = (async () => {
    const cfg = paCfg(), st = paState(), b = await plexTvBase(), L = await paLibraries(b);
    const fx = await fetch(`${b.tv}/api/users`, { signal: AbortSignal.timeout(15000), headers: { ...b.hdr, Accept: 'application/xml' } });
    if (!fx.ok) throw new Error('plex.tv answered ' + fx.status);
    const fr = PA.friends(await fx.text(), b.ident);
    // Discord: the members and their roles, if the bot is in a server.
    let dc = null, dcError = '';
    const gid = (db.settings.discordServer || {}).guild;
    if (gid && (db.settings.bots || {}).discord) try { dc = await bots.members(gid); } catch (e) { dcError = e.message; }
    const byEmail = new Map(); for (const r of membarrAll()) byEmail.set(r.email, r.id);
    for (const u of db.users) if (u.email && u.chats && u.chats.discord && !byEmail.has(String(u.email).toLowerCase())) byEmail.set(String(u.email).toLowerCase(), u.chats.discord);
    const dm = new Map(((dc || {}).members || []).map(m => [m.id, m]));
    const people = [], now = Date.now();
    for (const f of fr) {
      if (cfg.skip.includes(f.id)) { people.push({ id: f.id, name: f.name, email: f.email, profile: '', why: 'left alone', state: 'skip' }); continue; }
      const did = f.email ? byEmail.get(f.email) : '', mem = did ? dm.get(did) : null;
      const { p, why } = PA.pick(cfg, { id: f.id, roles: mem ? mem.roles : [], discord: !!mem });
      const row = { id: f.id, name: f.name, email: f.email, discord: mem ? mem.name : '', roles: mem ? mem.roles : [], profile: p.id, profileName: p.name, why, state: 'ok' };
      if (!f.share) { row.state = 'pending'; row.note = 'Has not accepted the invite yet'; people.push(row); continue; }
      const pl = PA.plan(p, f, L.ratings, L.map, st.applied[f.id]);
      if (!pl) { people.push(row); continue; }
      row.state = 'change'; row.change = [pl.libs ? 'libraries' : '', pl.filters ? 'age ratings and labels' : ''].filter(Boolean).join(' and ');
      if (opts.dry || !cfg.on) { people.push(row); continue; }
      try {
        if (pl.libs) { const r = await fetch(`${b.tv}/api/servers/${encodeURIComponent(b.ident)}/shared_servers/${encodeURIComponent(f.share.id)}`, { method: 'PUT', signal: AbortSignal.timeout(15000), headers: { ...b.hdr, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ server_id: b.ident, shared_server: { library_section_ids: pl.ids, invited_id: +f.id } }) });
          if (!r.ok) throw new Error('plex.tv answered ' + r.status + ' for the libraries'); st.applied[f.id] = pl.ids.join(','); }
        if (pl.filters) { const q = new URLSearchParams({ allowSync: pl.sync ? '1' : '0', allowCameraUpload: '0', allowChannels: '0', filterMovies: pl.filter, filterTelevision: pl.filter, filterMusic: '' });
          const r = await fetch(`${b.tv}/api/friends/${encodeURIComponent(f.id)}?${q}`, { method: 'PUT', signal: AbortSignal.timeout(15000), headers: b.hdr });
          if (!r.ok) throw new Error('plex.tv answered ' + r.status + ' for the restrictions'); }
        row.state = 'changed';
        st.log.unshift({ at: now, name: f.name, profile: p.name, why, what: row.change }); st.log = st.log.slice(0, 100);
      } catch (e) { row.state = 'error'; row.note = e.message; }
      people.push(row);
    }
    st.people = people; st.at = now; st.dcError = dcError; st.libs = L.dirs; st.ratings = L.ratings; save();
    const changed = people.filter(x => x.state === 'changed');
    if (changed.length) feed('@admins', 'info', 'Plex access updated', changed.map(x => `${x.name} → ${x.profileName}`).join(', ').slice(0, 300), 'plexaccess');
    return { people, dcError, libs: L.dirs, ratings: L.ratings, at: now };
  })();
  try { return await paBusy; } finally { paBusy = null; }
}
// The highest age a person may watch by their Plex access profile (18 = anything); matched by their email.
function paAgeOf(u) {
  const c = paCfg(); if (!c.on || !u || u.role === 'admin') return 18;
  const em = String(u.email || '').toLowerCase(); if (!em) return 18;
  const row = (paState().people || []).find(x => x.email === em && x.state !== 'skip'); if (!row) return 18;
  const p = row.profile === 'default' ? c.def : c.profiles.find(x => x.id === row.profile); return p ? p.maxAge : 18;
}
// ---------- The Discord server's own rhythm: a welcome message to each new member (once), and the weekly digest.
const dcGuideDefault = () => {
  const site = baseUrl();
  return ['**Welcome to our Plex!** 🎬 Here is how to get watching:', '',
    '**1. Accept the invite.** Plex emailed you an invite: open it, or sign in at https://app.plex.tv with that email and accept it under Settings → Shared servers (or the bell at the top).',
    '**2. Get the Plex app** on your device:',
    '• **Smart TV** (Samsung, LG, Android TV, Fire TV, Roku): find "Plex" in the TV\'s app store, open it, and it shows a code: enter it at https://plex.tv/link',
    '• **Phone or tablet**: Plex from the Play Store or App Store (playing on your own phone may ask for a one-time unlock; the TV apps and the web are free).',
    '• **Computer**: https://app.plex.tv in the browser.',
    '**3. Pick our server**: in the app, More → pick our server\'s name; our libraries then show on the left.',
    '**4. If it buffers**: in the player, tap the ⚙ and pick a lower quality (720p, 4 Mbps), and in Settings → Quality turn off "Automatically adjust quality" only if it keeps dropping.',
    '', '**Asking for something**: `/request` and the name. **Something wrong**: `/report`. **What to watch**: `/suggest`. **Is it down**: `/status`.',
    site ? `**Website**: ${site} (sign in with Plex).` : ''].filter(x => x !== '').join('\n');
};
async function dcRhythm() {
  const c = db.settings.discordServer || {}; if (!c.guild || !(db.settings.bots || {}).discord) return;
  // Welcome: everyone with a member role gets the guide once. The first look only notes who is there already.
  if (c.welcomeDm !== false) {
    const want = (c.roles || []).map(r => String(r).toLowerCase()); let list = null;
    try { list = (await bots.members(c.guild)).members; } catch (e) { c.welcomeError = e.message; }
    if (list) {
      delete c.welcomeError; const seen = db.dcWelcomed || null, isMember = m => !want.length || m.roles.some(r => want.includes(String(r).toLowerCase()));
      if (!seen) db.dcWelcomed = Object.fromEntries(list.filter(isMember).map(m => [m.id, Date.now()]));
      else for (const m of list.filter(isMember)) if (!seen[m.id]) {
        seen[m.id] = Date.now();
        try { await bots.tell('discord', m.id, String(c.welcomeText || dcGuideDefault()).slice(0, 1990)); audit('GoatMediaStackarr', 'Welcomed a Discord member', m.name); } catch (e) { console.log('[bots] welcome: ' + e.message); }
      }
      save();
    }
  }
  // The weekly digest, on its day and hour (Sunday 6 pm unless changed), once a week.
  const d = new Date(), day = c.digestDay == null ? 0 : +c.digestDay, hour = c.digestHour == null ? 18 : +c.digestHour, wk = monthKey(d) + ':' + Math.floor(d.getDate() / 7);
  if (c.digest !== false && (c.channels || {}).news && d.getDay() === day && d.getHours() === hour && c.digestAt !== wk) { c.digestAt = wk; save(); await dcDigest().catch(e => console.log('[bots] digest: ' + e.message)); }
}
async function dcDigest() {
  const n = await newsData({ days: 7, max: 10 }), c = db.settings.discordServer || {}, embeds = [], lines = [];
  // Most watched this week (Tautulli).
  const tt = db.services.find(x => x.type === 'tautulli' && x.apiKey);
  if (tt) try {
    const r = await fetch(`${tt.url.replace(/\/+$/, '')}/api/v2?apikey=${encodeURIComponent(tt.apiKey)}&cmd=get_home_stats&time_range=7&stats_count=5`, { signal: AbortSignal.timeout(10000) });
    const data = ((await r.json()).response || {}).data || [], top = id => ((data.find(x => x.stat_id === id) || {}).rows || []).slice(0, 5).map((x, i) => `${i + 1}. ${x.title}${x.year ? ' (' + x.year + ')' : ''}`);
    const mv = top('popular_movies'), tv = top('popular_tv');
    if (mv.length || tv.length) embeds.push({ title: '🔥 Most watched this week', color: 0xff7a45, fields: [...(mv.length ? [{ name: 'Movies', value: mv.join('\n').slice(0, 1000), inline: true }] : []), ...(tv.length ? [{ name: 'Shows', value: tv.join('\n').slice(0, 1000), inline: true }] : [])] });
  } catch {}
  if (n.added.length) embeds.push({ title: `🆕 New this week: ${n.added.length}${n.added.length >= 10 ? '+' : ''}`, color: 0x3ecf8e, description: n.added.slice(0, 10).map(x => `• ${x.title}${x.year ? ' (' + x.year + ')' : ''}`).join('\n').slice(0, 1500) });
  if (n.soon.length) embeds.push({ title: '📅 Coming up', color: 0x5b8cff, description: n.soon.slice(0, 8).map(x => `• ${when(x.at)}: ${x.title}${x.sub && x.sub !== 'Movie' ? ' ' + x.sub : ''}`).join('\n').slice(0, 1500) });
  const leaving = (db.leaving || []).slice().sort((a, b) => a.at - b.at).slice(0, 5);
  if (leaving.length) embeds.push({ title: '⏳ Leaving soon', color: 0xf5b942, description: leaving.map(x => `• ${x.title}${x.year ? ' (' + x.year + ')' : ''}: ${when(x.at)}`).join('\n') + '\nPress **Keep** to save one.' });
  if (!embeds.length) return;
  const components = leaving.length ? [{ type: 1, components: leaving.map(x => ({ type: 2, style: 2, label: ('Keep ' + x.title).slice(0, 80), custom_id: ('kp|' + x.key).slice(0, 100) })) }] : [];
  await bots.post(c.channels.news, '**This week on our Plex**', embeds.slice(0, 10), null, components);
}
// Membarr shares only the Default profile's libraries when it invites someone (the rest follows within minutes).
function paMembarrLibs() {
  const c = paCfg(); if (!c.on || !c.def.libs.length) return [];
  return c.def.libs.map(k => ((paState().libs || []).find(d => d.key === k) || {}).title).filter(Boolean);
}
async function jellyfinMakeUser(name, password) {
  const s = db.services.find(x => x.type === 'jellyfin' && x.apiKey); if (!s) throw new Error('No Jellyfin with an API key');
  const r = await jfGet(s, '/Users/New', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ Name: name, Password: password }) });
  return ((await r.json().catch(() => ({}))) || {}).Id || '';
}
const plexGet = async (s, pth) => {
  const x = await fetch(s.url.replace(/\/+$/, '') + pth, { signal: AbortSignal.timeout(8000), headers: { 'X-Plex-Token': s.apiKey, Accept: 'application/json' } });
  if (!x.ok) throw new Error('Plex returned ' + x.status); return x.json();
};
const streamsOf = async s => (await mediaSessions(s)).filter(x => ['playing', 'buffering'].includes(x.state));
const bz = async (s, pth, opt = {}) => {
  const x = await fetch(s.url.replace(/\/+$/, '') + pth, { signal: AbortSignal.timeout(60000), ...opt, headers: { 'X-API-KEY': s.apiKey, ...(opt.headers || {}) } });
  const t = await x.text(); let d = null; try { d = JSON.parse(t); } catch {}
  if (!x.ok) throw new Error((d && (d.message || d.error)) || 'Bazarr returned ' + x.status); return d;
};
// Jackett's own settings API. It answers to the same API key that the searches use.
const jkCookies = new Map();
// Jackett's settings door wants either no password at all, or a login. With an admin password saved for the app, GoatMediaStackarr signs in like the browser does.
async function jkSession(s, force) {
  if (!s.pass) return '';
  const c = jkCookies.get(s.id);
  if (!force && c && c.pw === s.pass && Date.now() - c.at < 20 * 60e3) return c.v;
  const r = await fetch(s.url.replace(/\/+$/, '') + '/UI/Dashboard', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ password: s.pass }) });
  const ck = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map(x => x.split(';')[0]).find(x => /^Jackett=./i.test(x));
  if (!ck) throw Object.assign(new Error('Jackett did not accept the admin password saved in Settings, Apps.'), { plain: true });
  jkCookies.set(s.id, { v: ck, pw: s.pass, at: Date.now() }); return ck;
}
const jk = async (s, path, opt = {}, retry = true) => {
  const cookie = await jkSession(s, !retry), url = s.url.replace(/\/+$/, '') + '/api/v2.0/indexers' + path;
  const r = await fetch(cookie || opt.noKey ? url : url + (path.includes('?') ? '&' : '?') + 'apikey=' + encodeURIComponent(s.apiKey || ''),
    { method: opt.method || 'GET', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: opt.body, signal: AbortSignal.timeout(opt.timeout || 30000) });
  const t = await r.text(); let d = null; try { d = JSON.parse(t); } catch {}
  if (!r.ok) {
    if (retry && cookie && (r.status === 401 || r.status === 403 || r.status === 302)) return jk(s, path, opt, false);
    if (!cookie && !opt.noKey && [400, 401, 403].includes(r.status)) { try { return await jk(s, path, { ...opt, noKey: true }, false); } catch {} }   // a Jackett with no admin password lets its settings door open without the key
    throw Object.assign(new Error((d && (d.error || d.message)) || 'Jackett returned ' + r.status), { plain: true, code: r.status });
  }
  return d;
};
// Jackett only has two doors that answer to the API key alone: the torznab address (list of indexers, searches) and,
// on some versions, its settings API. The list tries the settings API first and falls back to the torznab list.
const xmlAttr = (t, n) => (new RegExp('\\b' + n + '="([^"]*)"').exec(t) || [])[1] || '';
const xmlText = (b, n) => { const m = new RegExp('<' + n + '>([\\s\\S]*?)</' + n + '>').exec(b); return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim() : ''; };
const jkTorznab = async (s, id, query) => {
  const r = await fetch(`${s.url.replace(/\/+$/, '')}/api/v2.0/indexers/${encodeURIComponent(id)}/results/torznab/api?apikey=${encodeURIComponent(s.apiKey || '')}&${query}`, { signal: AbortSignal.timeout(45000) });
  const t = await r.text();
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error('Jackett did not accept the API key.'), { plain: true });
  return { ok: r.ok, text: t };
};
async function jkList(s, configured) {
  try { const l = await jk(s, '?configured=true'.replace('true', String(configured))); if (Array.isArray(l)) return configured ? l.filter(x => x.configured !== false) : l.filter(x => !x.configured); } catch {}
  const x = await jkTorznab(s, 'all', `t=indexers&configured=${configured}`);
  if (!x.ok || !/<indexers/i.test(x.text)) throw Object.assign(new Error('Jackett did not give its list of indexers. Check the address and API key of Jackett in Settings, Apps.'), { plain: true });
  return [...x.text.matchAll(/<indexer\b([^>]*)>([\s\S]*?)<\/indexer>/g)].map(m => ({ id: xmlAttr(m[1], 'id'), name: xmlText(m[2], 'title'), description: xmlText(m[2], 'description'), type: xmlText(m[2], 'type'), language: xmlText(m[2], 'language'),
    site_link: xmlText(m[2], 'link'), configured: xmlAttr(m[1], 'configured') === 'true', last_error: '' })).filter(i => i.id);
}
const JK_EDIT = ['inputstring', 'inputtext', 'inputbool', 'inputcheckbox', 'inputselect', 'inputtags'], JK_BOOL = ['inputbool', 'inputcheckbox'];
const jkField = f => {
  const t = String(f.type || ''), base = { id: String(f.id), type: t, name: String(f.name || f.id).slice(0, 200) };
  if (t === 'displayinfo') return { ...base, text: String(f.value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600) };
  if (!JK_EDIT.includes(t)) return null;
  if (JK_BOOL.includes(t)) return { ...base, value: !!f.value };
  if (t === 'inputselect') return { ...base, value: String(f.value == null ? '' : f.value), options: Object.entries(f.options || {}).map(([k, v]) => [String(k), String(v)]) };
  return { ...base, value: Array.isArray(f.value) ? f.value.join(', ') : String(f.value == null ? '' : f.value).slice(0, 2000) };
};
const jkCoerce = (f, v) => JK_BOOL.includes(f.type) ? v === true : f.type === 'inputtags' ? String(v).split(',').map(x => x.trim()).filter(Boolean).slice(0, 50) : String(v == null ? '' : v).slice(0, 2000);
const GB = n => (n / 1073741824).toFixed(n > 1e11 ? 0 : 1) + ' GB';
const hx = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Gathers everything the weekly newsletter talks about. Each part is optional: an app that is down just leaves its part out.
// o (for the newsletters): days to look back, which Sonarr/Radarr (sids), movies and/or shows (kinds), how many titles (max).
async function newsData(o = {}) {
  const days = Math.min(90, Math.max(1, +o.days || 7)), wk = Date.now() - days * DAY, hist = db.history.filter(h => h.at >= wk), rq = db.requests.filter(r => r.at >= wk);
  const kinds = o.kinds || { movie: true, tv: true }, arr = db.services.filter(s => ['sonarr', 'radarr'].includes(s.type) && (!(o.sids || []).length || o.sids.includes(s.id)) && (s.type === 'sonarr' ? kinds.tv !== false : kinds.movie !== false));
  const added = (await Promise.all(arr.map(s => artItems(s).catch(() => [])))).flat().filter(x => x.added && Date.parse(x.added) >= wk).sort((a, b) => Date.parse(b.added) - Date.parse(a.added)).slice(0, Math.min(40, +o.max || 8));
  const soon = [], from = new Date().toISOString().slice(0, 10), to = new Date(Date.now() + Math.min(days, 14) * DAY).toISOString().slice(0, 10);
  await Promise.all(arr.map(async s => { try {
    const tv = s.type === 'sonarr', d = await ext(s, `/api/v3/calendar?start=${from}&end=${to}&unmonitored=false` + (tv ? '&includeSeries=true' : ''));
    for (const x of Array.isArray(d) ? d : []) soon.push(tv ? { at: x.airDateUtc || x.airDate, title: cut((x.series || {}).title, 80), sub: `S${String(x.seasonNumber).padStart(2, '0')}E${String(x.episodeNumber).padStart(2, '0')}` }
      : { at: x.digitalRelease || x.physicalRelease || x.inCinemas, title: cut(x.title, 80), sub: 'Movie' });
  } catch {} }));
  soon.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const arrays = [];
  for (const u of db.services.filter(x => x.type === 'unraid')) try { const k = (await gql(u, '{ array { capacity { kilobytes { used total } } } }')).array.capacity.kilobytes; arrays.push({ name: u.name, pct: Math.round(+k.used / +k.total * 100) }); } catch {}
  return { added, soon: soon.slice(0, 8), hist: hist.length, size: hist.reduce((a, h) => a + (h.size || 0), 0), made: rq.length, approved: rq.filter(r => r.status === 'approved').length, ready: rq.filter(r => r.stage === 'available').length,
    waiting: db.requests.filter(r => r.status === 'pending').length, reports: db.reports.filter(r => r.status === 'open').length, off: db.services.filter(x => health[x.id] && !health[x.id].ok).map(x => x.name), arrays };
}
const when = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' }); };
function newsText(n) {
  const l = ['GoatMediaStackarr weekly newsletter', ''];
  if (n.added.length) { l.push('Added this week'); n.added.forEach(x => l.push(`  ${x.title}${x.year ? ' (' + x.year + ')' : ''}`)); l.push(''); }
  if (n.soon.length) { l.push('Coming up'); n.soon.forEach(x => l.push(`  ${when(x.at)}  ${x.title} ${x.sub}`)); l.push(''); }
  l.push(`Downloads finished: ${n.hist}${n.hist ? ' (' + GB(n.size) + ')' : ''}`);
  l.push(`Requests this week: ${n.made} made, ${n.approved} approved, ${n.ready} ready to watch`);
  if (n.waiting) l.push(`Waiting for approval: ${n.waiting}`);
  if (n.reports) l.push(`Open problem reports: ${n.reports}`);
  l.push(n.off.length ? 'Apps not responding: ' + n.off.join(', ') : 'All apps are responding');
  n.arrays.forEach(a => l.push(`${a.name} array: ${a.pct}% used`));
  return l.join('\n');
}
// The email version. Inline styles only and a single column, so it reads the same in Gmail, Outlook and on a phone.
function newsHtml(n, link, o = {}) {
  const days = +o.days || 7, wkly = days === 7, parts = { added: true, soon: true, stats: true, ...(o.parts || {}) };
  const F = 'font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif', h = t => `<h2 style="${F};font-size:15px;margin:26px 0 10px;color:#111">${hx(t)}</h2>`;
  const tile = x => { const img = /^https:\/\//.test(x.poster) ? `<img src="${hx(x.poster)}" width="104" height="156" alt="" style="display:block;width:104px;height:156px;object-fit:cover;border-radius:6px;background:#ddd">` : `<div style="width:104px;height:156px;border-radius:6px;background:#2b3245;color:#fff;${F};font-size:12px;text-align:center;line-height:156px">${x.tv ? 'TV' : 'Film'}</div>`;
    return `<td width="112" valign="top" style="padding:0 8px 12px 0">${img}<div style="${F};font-size:12px;font-weight:600;margin-top:6px;color:#111;width:104px">${hx(x.title)}</div><div style="${F};font-size:11px;color:#667">${x.year || ''}</div></td>`; };
  let rows = ''; for (let i = 0; i < n.added.length; i += 4) rows += '<tr>' + n.added.slice(i, i + 4).map(tile).join('') + '</tr>';
  const stat = (v, t) => `<td align="center" style="padding:12px 4px;background:#f2f4f8;border-radius:8px"><div style="${F};font-size:22px;font-weight:700;color:#111">${hx(v)}</div><div style="${F};font-size:11px;color:#667">${hx(t)}</div></td>`;
  const li = t => `<li style="${F};font-size:13px;color:#222;margin:4px 0">${t}</li>`;
  return `<!doctype html><html><body style="margin:0;background:#e9ecf2"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:12px"><tr><td style="padding:26px 26px 8px">
<div style="${F};font-size:12px;color:#667">${hx(when(Date.now()))}</div><div style="${F};font-size:24px;font-weight:700;color:#111;margin-top:2px">${hx(o.title || 'Your week on GoatMediaStackarr')}</div>${o.intro ? `<p style="${F};font-size:14px;color:#333;margin:10px 0 0;white-space:pre-line">${hx(o.intro)}</p>` : ''}
${parts.added && n.added.length ? h(wkly ? 'Added this week' : days === 1 ? 'Added today' : `Added in the last ${days} days`) + `<table role="presentation" cellpadding="0" cellspacing="0">${rows}</table>` : ''}
${parts.soon && n.soon.length ? h('Coming up') + `<ul style="margin:0;padding-left:18px">${n.soon.map(x => li(`<b>${hx(when(x.at))}</b> &nbsp;${hx(x.title)} <span style="color:#667">${hx(x.sub)}</span>`)).join('')}</ul>` : ''}
${parts.stats ? h(wkly ? 'This week in numbers' : `The last ${days} day${days === 1 ? '' : 's'} in numbers`) + `<table role="presentation" width="100%" cellpadding="0" cellspacing="6"><tr>${stat(n.hist, 'downloads finished')}${stat(n.made, 'requests made')}${stat(n.ready, 'ready to watch')}</tr></table>
<ul style="margin:12px 0 0;padding-left:18px">${n.waiting ? li(`${n.waiting} request${n.waiting > 1 ? 's' : ''} waiting for approval`) : ''}${n.reports ? li(`${n.reports} open problem report${n.reports > 1 ? 's' : ''}`) : ''}${li(n.off.length ? 'Not responding: ' + hx(n.off.join(', ')) : 'All apps are responding')}${n.arrays.map(a => li(`${hx(a.name)} array is ${a.pct}% full`)).join('')}</ul>` : ''}
${link ? `<p style="margin:26px 0 0"><a href="${hx(link)}" style="${F};display:inline-block;background:#4f7cff;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:8px">Open GoatMediaStackarr</a></p>` : ''}
</td></tr><tr><td style="padding:22px 26px;${F};font-size:11px;color:#889">${hx(o.foot || 'You get this because the weekly newsletter is on in GoatMediaStackarr, under Settings, Alerts.')}</td></tr></table></td></tr></table></body></html>`;
}
const sendNews = async (all = false) => { const n = await newsData(), w = db.settings.weekly || {}; if (w.on || all) await notify('weekly', 'GoatMediaStackarr weekly newsletter', newsText(n), newsHtml(n, baseUrl())); return w.everyone ? sendPersonal(n).catch(e => ({ sent: 0, error: e.message })) : { sent: 0 }; };
// The weekly email for everyone (when the admin turns it on): what is new for them, their requests that came in,
// what landed from their watchlist, and what is coming. Each person can turn it off under Account.
function newsFor(u, n) {
  const wk = Date.now() - 7 * DAY;
  const added = n.added.filter(x => kidsOk(u, x.cert));
  const ready = db.requests.filter(r => r.uid === u.id && r.toldReady >= wk).map(r => ({ title: r.title, year: r.year, poster: r.poster }));
  const wl = (db.watchlist || []).filter(w => w.uid === u.id && w.told >= wk && !ready.some(r => r.title === w.title)).map(w => ({ title: w.title, year: w.year, poster: w.poster }));
  const waiting = db.requests.filter(r => r.uid === u.id && r.status === 'pending').length;
  return { added, ready, wl, soon: u.kids ? [] : n.soon, waiting };
}
function personalText(u, p) {
  const l = [`Hi ${u.name}, here is your week`, ''], t = x => `  ${x.title}${x.year ? ' (' + x.year + ')' : ''}`;
  if (p.ready.length) { l.push('Your requests that are ready'); p.ready.forEach(x => l.push(t(x))); l.push(''); }
  if (p.wl.length) { l.push('From your watchlist, now here'); p.wl.forEach(x => l.push(t(x))); l.push(''); }
  if (p.added.length) { l.push('New in the library'); p.added.forEach(x => l.push(t(x))); l.push(''); }
  if (p.soon.length) { l.push('Coming up'); p.soon.forEach(x => l.push(`  ${when(x.at)}  ${x.title} ${x.sub}`)); l.push(''); }
  if (p.waiting) l.push(`${p.waiting} of your request${p.waiting > 1 ? 's are' : ' is'} waiting for approval.`);
  l.push('', 'To stop these emails, turn off "Weekly email" under Account.');
  return l.join('\n');
}
function personalHtml(u, p, link) {
  const F = 'font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif', h = t => `<h2 style="${F};font-size:15px;margin:26px 0 10px;color:#111">${hx(t)}</h2>`;
  const tile = x => { const img = /^https:\/\//.test(x.poster || '') ? `<img src="${hx(x.poster)}" width="104" height="156" alt="" style="display:block;width:104px;height:156px;object-fit:cover;border-radius:6px;background:#ddd">` : `<div style="width:104px;height:156px;border-radius:6px;background:#2b3245"></div>`;
    return `<td width="112" valign="top" style="padding:0 8px 12px 0">${img}<div style="${F};font-size:12px;font-weight:600;margin-top:6px;color:#111;width:104px">${hx(x.title)}</div><div style="${F};font-size:11px;color:#667">${hx(x.year || '')}</div></td>`; };
  const grid = l => { let r = ''; for (let i = 0; i < l.length; i += 4) r += '<tr>' + l.slice(i, i + 4).map(tile).join('') + '</tr>'; return `<table role="presentation" cellpadding="0" cellspacing="0">${r}</table>`; };
  const li = t => `<li style="${F};font-size:13px;color:#222;margin:4px 0">${t}</li>`;
  return `<!doctype html><html><body style="margin:0;background:#e9ecf2"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:12px"><tr><td style="padding:26px 26px 8px">
<div style="${F};font-size:12px;color:#667">${hx(when(Date.now()))}</div><div style="${F};font-size:24px;font-weight:700;color:#111;margin-top:2px">Hi ${hx(u.name)}, here is your week</div>
${p.ready.length ? h('Your requests that are ready') + grid(p.ready.slice(0, 8)) : ''}${p.wl.length ? h('From your watchlist, now here') + grid(p.wl.slice(0, 8)) : ''}
${p.added.length ? h('New in the library') + grid(p.added) : ''}
${p.soon.length ? h('Coming up') + `<ul style="margin:0;padding-left:18px">${p.soon.map(x => li(`<b>${hx(when(x.at))}</b> &nbsp;${hx(x.title)} <span style="color:#667">${hx(x.sub)}</span>`)).join('')}</ul>` : ''}
${p.waiting ? `<p style="${F};font-size:13px;color:#222">${p.waiting} of your request${p.waiting > 1 ? 's are' : ' is'} waiting for approval.</p>` : ''}
${link ? `<p style="margin:26px 0 0"><a href="${hx(link)}" style="${F};display:inline-block;background:#4f7cff;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:8px">Open GoatMediaStackarr</a></p>` : ''}
</td></tr><tr><td style="padding:22px 26px;${F};font-size:11px;color:#889">To stop these emails, turn off <i>Weekly email</i> under Account${link ? ` (<a href="${hx(link)}/settings" style="color:#889">${hx(link)}/settings</a>)` : ''}.</td></tr></table></td></tr></table></body></html>`;
}
const personalFolk = () => db.users.filter(u => u.email && !u.noWeekly);
// ---------- Newsletters, like Tautulli's: as many as you like, each with its own schedule, time frame, libraries, parts,
// subject, words at the top and who gets it (alert channels and/or everyone's email). Sent ones are kept to look at again.
const NL_EVERY = ['day', 'week', 'month', 'year'];
const nlClean = (b, o = {}) => {
  const ch = new Set(((db.alerts || {}).channels || []).map(c => c.id)), sv = new Set(db.services.filter(s => ['sonarr', 'radarr'].includes(s.type)).map(s => s.id));
  const g = (k, d) => b[k] != null ? b[k] : o[k] != null ? o[k] : d, num = (v, lo, hi, d) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : d;
  const every = NL_EVERY.includes(b.every) ? b.every : o.every || 'week', parts = g('parts', {}), kinds = g('kinds', {}), to = g('to', {});
  return { id: o.id || uid(), name: cut(String(g('name', 'Newsletter')).trim() || 'Newsletter', 60), on: !!g('on', false), every,
    day: every === 'year' ? num(g('day', 20), 1, 31, 20) : num(g('day', every === 'month' ? 1 : 0), every === 'month' ? 1 : 0, every === 'month' ? 28 : 6, every === 'month' ? 1 : 0), hour: num(g('hour', 9), 0, 23, 9),
    days: num(g('days', every === 'day' ? 1 : every === 'month' ? 30 : 7), 1, 90, 7), max: num(g('max', 12), 1, 40, 12),
    parts: { added: parts.added !== false, soon: parts.soon !== false, stats: parts.stats !== false }, kinds: { movie: kinds.movie !== false, tv: kinds.tv !== false },
    sids: (Array.isArray(g('sids', [])) ? g('sids', []) : []).filter(x => sv.has(x)).slice(0, 20),
    to: { channels: (Array.isArray(to.channels) ? to.channels : []).filter(x => ch.has(x)).slice(0, 20), everyone: !!to.everyone },
    subject: cut(String(g('subject', '{name}: {count} new since {since}')), 200), intro: cut(String(g('intro', '')), 1000), last: o.id ? o.last || 0 : Date.now(), archive: o.archive || [] };
};
const nlSubject = (nl, n) => AL.render(nl.subject || '{name}', { name: nl.name, date: when(Date.now()), days: nl.days, count: n.added.length, since: when(Date.now() - nl.days * DAY) }) || nl.name;
const nlOpts = nl => ({ days: nl.days, title: nl.name, intro: nl.intro, parts: nl.parts, foot: `You get this because the "${nl.name}" newsletter is on in GoatMediaStackarr, under Settings, Alerts.` });
// When it was last due: today (or the right weekday, or day of the month) at its hour, else the time before that.
function nlDue(nl, now = Date.now()) {
  const d = new Date(now); d.setHours(nl.hour, 0, 0, 0);
  if (nl.every === 'day') { if (d.getTime() > now) d.setDate(d.getDate() - 1); }
  else if (nl.every === 'week') { d.setDate(d.getDate() - ((d.getDay() - nl.day + 7) % 7)); if (d.getTime() > now) d.setDate(d.getDate() - 7); }
  else if (nl.every === 'year') { d.setMonth(11, nl.day); if (d.getTime() > now) d.setFullYear(d.getFullYear() - 1); }
  else { d.setDate(nl.day); if (d.getTime() > now) d.setMonth(d.getMonth() - 1); }
  return d.getTime();
}
async function nlSend(nl) {
  if (nl.every === 'year') return wrapSend(nl);
  const n = await newsData({ days: nl.days, sids: nl.sids, kinds: nl.kinds, max: nl.max });
  if (!n.added.length && !(nl.parts.soon && n.soon.length) && !nl.parts.stats) return { sent: 0, empty: true };
  const subject = nlSubject(nl, n), html = newsHtml(n, baseUrl(), nlOpts(nl)), text = newsText(n).replace(/^GoatMediaStackarr weekly newsletter/, nl.name);
  let sent = 0; const errors = [];
  for (const c of ((db.alerts || {}).channels || []).filter(c => nl.to.channels.includes(c.id) && !channels.problem(c))) {
    try { await channels.send(c, subject, text, html); sent++; } catch (e) { errors.push((c.name || c.type) + ': ' + e.message); } }
  if (nl.to.everyone) { const c = mailer();
    if (!c) errors.push('Everyone: no email channel');
    else for (const u of personalFolk()) { const mine = { ...n, added: n.added.filter(x => kidsOk(u, x.cert)), soon: u.kids ? [] : n.soon };
      if (!mine.added.length && !mine.soon.length) continue;
      try { await require('./lib/smtp').sendMail({ host: c.host, port: c.port, secure: c.secure, user: c.user, pass: c.pass, from: c.from, insecure: !!c.insecure, to: u.email, subject, text: newsText(mine).replace(/^GoatMediaStackarr weekly newsletter/, nl.name), html: newsHtml(mine, baseUrl(), nlOpts(nl)) }); sent++; }
      catch (e) { errors.push(u.name + ': ' + e.message); } } }
  nl.archive = [{ at: Date.now(), subject, html, sent }, ...(nl.archive || [])].slice(0, 6);
  if (errors.length) audit('system', 'Newsletter not sent to some', nl.name + ': ' + errors.slice(0, 3).join('; '));
  save(); return { sent, errors };
}
// The December newsletter: everyone's year in review to the channels, and each person their own by email.
const wrapSubject = (nl, year) => AL.render(nl.subject || '{name}: {year} in review', { name: nl.name, year, date: when(Date.now()), count: '', since: '', days: '' }) || `${year} in review`;
function wrappedHtml(v, link, o = {}) {
  const F = 'font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif', h = t => `<h2 style="${F};font-size:15px;margin:24px 0 8px;color:#111">${hx(t)}</h2>`, w = v.watch;
  const big = (n, t) => `<td align="center" style="padding:14px 4px;background:#f2f4f8;border-radius:8px"><div style="${F};font-size:26px;font-weight:700;color:#111">${hx(n)}</div><div style="${F};font-size:11px;color:#667">${hx(t)}</div></td>`;
  const ol = l => `<ol style="margin:0;padding-left:20px">${l.map(x => `<li style="${F};font-size:13px;color:#222;margin:4px 0"><b>${hx(x.title)}</b> <span style="color:#667">${x.seconds >= 3600 ? Math.round(x.seconds / 3600) + ' h' : Math.round(x.seconds / 60) + ' min'}</span></li>`).join('')}</ol>`;
  const dt = x => new Date(x + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  const facts = w ? [w.day ? `${v.name === 'Everyone' ? 'The busiest night was' : 'Your night was'} ${w.day}${w.hour != null ? `, mostly around ${String(w.hour).padStart(2, '0')}:00` : ''}.` : '', w.binge ? `Longest binge: ${w.binge.episodes} episodes of ${w.binge.title} on ${dt(w.binge.date)}.` : '', w.first ? `It started with ${w.first.title} on ${dt(w.first.date)}.` : ''].filter(Boolean) : [];
  const rq = v.requests;
  return `<!doctype html><html><body style="margin:0;background:#e9ecf2"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:12px"><tr><td style="padding:26px 26px 8px">
<div style="${F};font-size:12px;color:#b07a00;font-weight:700;letter-spacing:.08em;text-transform:uppercase">${hx(v.year)} in review</div><div style="${F};font-size:24px;font-weight:700;color:#111;margin-top:2px">${hx(o.title || (v.name === 'Everyone' ? 'Everyone on the server' : v.name))}</div>${o.intro ? `<p style="${F};font-size:14px;color:#333;margin:10px 0 0;white-space:pre-line">${hx(o.intro)}</p>` : ''}
${w ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="margin-top:14px"><tr>${big(Math.round(w.seconds / 3600).toLocaleString('en-GB'), 'hours watched')}${big(w.episodes, 'episodes')}${big(w.movies, 'movies')}</tr></table>` : ''}
${facts.map(f => `<p style="${F};font-size:14px;color:#222;margin:8px 0">${hx(f)}</p>`).join('')}
${w && w.topShows.length ? h('Top shows') + ol(w.topShows) : ''}${w && w.topMovies.length ? h('Top movies') + ol(w.topMovies) : ''}
${w && w.people && w.people.length ? h('Who watched the most') + ol(w.people) : ''}
${h('Requests')}<p style="${F};font-size:13px;color:#222;margin:0">${rq.made ? `${rq.made} request${rq.made === 1 ? '' : 's'}, ${rq.ready} ready to watch.` : 'No requests this year.'}</p>
${v.added ? `<p style="${F};font-size:13px;color:#667;margin:8px 0 0">The library grew by ${v.added.movies} movies and ${v.added.shows} shows.</p>` : ''}
${link ? `<p style="${F};font-size:13px;margin:20px 0 0"><a href="${hx(link)}/dashboard" style="color:#2a62d6">See it all in GoatMediaStackarr</a></p>` : ''}
</td></tr><tr><td style="padding:22px 26px;${F};font-size:11px;color:#889">${hx(o.foot || '')}</td></tr></table></td></tr></table></body></html>`;
}
const wrappedText = v => { const w = v.watch; return [`${v.year} in review: ${v.name}`, w ? `${Math.round(w.seconds / 3600)} hours, ${w.episodes} episodes, ${w.movies} movies.` : '', w && w.topShows.length ? 'Top shows: ' + w.topShows.map(x => x.title).join(', ') : '', w && w.topMovies.length ? 'Top movies: ' + w.topMovies.map(x => x.title).join(', ') : '', `Requests: ${v.requests.made}, ${v.requests.ready} ready to watch.`].filter(Boolean).join('\n'); };
async function wrapSend(nl) {
  const now = new Date(), year = now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1, subject = wrapSubject(nl, year), opts = { intro: nl.intro, foot: nlOpts(nl).foot };
  const all = await wrapped(year, null), html = wrappedHtml(all, baseUrl(), opts);
  let sent = 0; const errors = [];
  for (const c of ((db.alerts || {}).channels || []).filter(c => nl.to.channels.includes(c.id) && !channels.problem(c))) {
    try { await channels.send(c, subject, wrappedText(all), html); sent++; } catch (e) { errors.push((c.name || c.type) + ': ' + e.message); } }
  if (nl.to.everyone) { const c = mailer();
    if (!c) errors.push('Everyone: no email channel');
    else for (const u of personalFolk()) { const v = await wrapped(year, u).catch(() => null); if (!v || (!v.watch && !v.requests.made)) continue;
      try { await require('./lib/smtp').sendMail({ host: c.host, port: c.port, secure: c.secure, user: c.user, pass: c.pass, from: c.from, insecure: !!c.insecure, to: u.email, subject, text: wrappedText(v), html: wrappedHtml(v, baseUrl(), opts) }); sent++; }
      catch (e) { errors.push(u.name + ': ' + e.message); } } }
  nl.archive = [{ at: Date.now(), subject, html, sent }, ...(nl.archive || [])].slice(0, 6);
  if (errors.length) audit('system', 'Newsletter not sent to some', nl.name + ': ' + errors.slice(0, 3).join('; '));
  save(); return { sent, errors };
}
async function nlTick() {
  for (const nl of db.newsletters || []) {
    if (!nl.on) continue; const due = nlDue(nl);
    if ((nl.last || 0) < due && Date.now() - due < 6 * 3600e3) { nl.last = Date.now(); save(); await nlSend(nl).catch(e => audit('system', 'Newsletter failed', nl.name + ': ' + e.message)); }
  }
}
async function sendPersonal(n) {
  if (!((db.settings.weekly || {}).everyone)) return { sent: 0 };
  const c = mailer(); if (!c) return { sent: 0, error: 'No email channel' };
  let sent = 0; const errors = [];
  for (const u of personalFolk()) {
    const pz = newsFor(u, n); if (!pz.added.length && !pz.ready.length && !pz.wl.length && !pz.soon.length) continue;
    try { await require('./lib/smtp').sendMail({ host: c.host, port: c.port, secure: c.secure, user: c.user, pass: c.pass, from: c.from, insecure: !!c.insecure, to: u.email,
      subject: 'Your week on GoatMediaStackarr', text: personalText(u, pz), html: personalHtml(u, pz, baseUrl()) }); sent++; }
    catch (e) { errors.push(u.name + ': ' + e.message); }
  }
  if (errors.length) audit('system', 'Weekly email not sent to some', errors.slice(0, 3).join('; '));
  return { sent, errors };
}
const BK = path.join(DATA, 'backups'), BKRE = /^(auto|pre-restore)-\d{4}-\d{2}-\d{2}-\d{4}\.json$/;
function backupNow(kind = 'auto', toCloud = true) {
  fs.mkdirSync(BK, { recursive: true, mode: 0o700 });
  const d = new Date().toISOString(), name = `${kind}-${d.slice(0, 10)}-${d.slice(11, 13)}${d.slice(14, 16)}.json`;
  fs.writeFileSync(path.join(BK, name), dehydrate(db), { mode: 0o600 });
  // Keep the number set, all kinds together, newest first (by the date in the name, not the name itself: "auto-…" and
  // "pre-restore-…" sort apart).
  const keep = (db.settings.backup && db.settings.backup.keep) || 7, when = f => f.replace(/^[a-z-]+-/, ''),
    all = fs.readdirSync(BK).filter(f => BKRE.test(f)).sort((a, b) => when(b).localeCompare(when(a)) || (b === name) - (a === name));
  for (const f of all.slice(Math.max(1, keep))) if (f !== name) try { fs.unlinkSync(path.join(BK, f)); } catch {}
  db.settings.backup = { ...(db.settings.backup || {}), last: Date.now() }; save();
  if (toCloud) cloudCopy(path.join(BK, name), name).catch(() => {});
  return name;
}
// Copies a backup to the cloud storage set under Settings → Backup (S3-compatible or WebDAV), and remembers how it went.
// ---------- Duplicate copies ----------
// A movie's folder holding more than one video (an old copy left after an upgrade, a second release copied in by
// hand), a show's folder with an episode twice, and a movie with a file in two Radarrs. Only files that are not the
// one Sonarr or Radarr knows are offered for removal (deleting those changes nothing in the apps); a movie in two
// Radarrs is taken out of the Radarr chosen, with its file, and kept out of it.
const VIDEO = /\.(mkv|mp4|m4v|avi|mov|wmv|ts|m2ts|webm|mpg|mpeg|iso)$/i, NOT_MAIN = /(^|[\s._-])(sample|trailer|featurette|extras?|behind[\s._-]?the[\s._-]?scenes|deleted[\s._-]?scenes)([\s._-]|$)/i;
const SKIP_DIRS = /^(extras?|featurettes?|behind the scenes|deleted scenes|interviews|scenes|shorts|trailers|samples?|subs|subtitles|other|\..*)$/i;
const DUP_MIN = 150 * 1024 * 1024;
let dupState = { at: 0, running: false, groups: [], error: '' };
function videosIn(dir, depth = 2) {
  const out = [];
  let l; try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of l) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth > 1 && !SKIP_DIRS.test(e.name)) out.push(...videosIn(f, depth - 1)); continue; }
    if (!e.isFile() || !VIDEO.test(e.name) || NOT_MAIN.test(e.name)) continue;
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (st.size >= DUP_MIN) out.push({ path: f, size: st.size, at: st.mtimeMs });
  }
  return out;
}
const SE = /S(\d{1,3})[ ._-]?E(\d{1,3})(?:[ ._-]?-?E(\d{1,3}))?|(\d{1,2})x(\d{2,3})/i;
async function dupScan() {
  if (dupState.running) return; dupState.running = true;
  const groups = [], byTmdb = new Map();
  try {
    for (const s of db.services.filter(x => x.type === 'radarr')) { try {
      for (const x of await arrGet(s, '/api/v3/movie')) {
        if (!x.hasFile || !x.movieFile) continue;
        if (+x.tmdbId > 0) byTmdb.set(+x.tmdbId, [...(byTmdb.get(+x.tmdbId) || []), { s, x }]);
        if (!x.path || !fs.existsSync(x.path)) continue;
        const known = path.join(x.path, x.movieFile.relativePath || ''), v = videosIn(x.path);
        if (v.length < 2) continue;
        const files = v.map(f => ({ ...f, tracked: f.path === known || f.path === x.movieFile.path }));
        if (!files.some(f => f.tracked)) continue;   // the known file is not where it should be: leave it to Radarr
        groups.push({ kind: 'movie', sid: s.id, app: s.name, id: x.id, title: x.title, year: x.year || 0, files, extra: files.filter(f => !f.tracked).reduce((a, f) => a + f.size, 0) });
      }
    } catch {} }
    // The same movie in two Radarrs (a 4K one and another, say).
    for (const [, l] of byTmdb) if (l.length > 1) {
      const files = l.map(({ s, x }) => ({ path: x.movieFile.path || path.join(x.path || '', x.movieFile.relativePath || ''), size: +x.movieFile.size || +x.sizeOnDisk || 0, tracked: true,
        sid: s.id, app: s.name, fileId: x.movieFile.id, movieId: x.id, quality: (((x.movieFile.quality || {}).quality) || {}).name || '' }));
      groups.push({ kind: 'twice', title: l[0].x.title, year: l[0].x.year || 0, files, extra: Math.min(...files.map(f => f.size)) });
    }
    for (const s of db.services.filter(x => x.type === 'sonarr')) { try {
      for (const x of await arrGet(s, '/api/v3/series')) {
        if (!x.path || !((x.statistics || {}).episodeFileCount > 0) || !fs.existsSync(x.path)) continue;
        const by = new Map();
        for (const f of videosIn(x.path, 3)) { const m = SE.exec(path.basename(f.path)); if (!m) continue;
          const k = m[1] ? `S${pad2(+m[1])}E${pad2(+m[2])}` : `S${pad2(+m[4])}E${pad2(+m[5])}`; by.set(k, [...(by.get(k) || []), f]); }
        const twice = [...by].filter(([, l]) => l.length > 1); if (!twice.length) continue;
        const known = new Set(((await arrGet(s, '/api/v3/episodefile?seriesId=' + x.id)) || []).map(e => e.path));
        for (const [k, l] of twice) { const files = l.map(f => ({ ...f, tracked: known.has(f.path) })); if (!files.some(f => f.tracked)) continue;
          groups.push({ kind: 'episode', sid: s.id, app: s.name, id: x.id, title: `${x.title} ${k}`, year: x.year || 0, files, extra: files.filter(f => !f.tracked).reduce((a, f) => a + f.size, 0) }); }
      }
    } catch {} }
    dupState = { at: Date.now(), running: false, groups: groups.sort((a, b) => b.extra - a.extra), error: '' };
  } catch (e) { dupState = { ...dupState, running: false, error: e.message }; }
}
let cloudBusy = null;   // the copy started by "Back up to the cloud now", while it runs
async function cloudCopy(file, name) {
  const c = CLOUD.clean({}, db.settings.cloud || {}); if (!c.on || CLOUD.problem(c) || DEMO) return null;
  try { const r = await CLOUD.send(c, file, name); db.settings.cloud = { ...db.settings.cloud, last: { at: Date.now(), ok: true, name } }; save(); return r; }
  catch (e) { db.settings.cloud = { ...db.settings.cloud, last: { at: Date.now(), ok: false, name, error: cut(e.message, 200) } }; save();
    feed('@admins', 'problem', 'Cloud backup failed', `${name}: ${e.message}`, 'settings'); notify('backup', 'Copying a backup to the cloud failed', `${name}: ${e.message}`).catch(() => {}); throw e; }
}
async function vpnStatus(s) {
  const c = vpnCache[s.id]; if (c && Date.now() - c.t < 60000) return c.r;
  const md = await qb(s, '/api/v2/sync/maindata?rid=0'), st = (md && md.server_state) || {}, ip = st.last_external_address_v4 || '';
  if (Date.now() - homeIp.t > 300000) {
    try { homeIp = { v: (await (await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(6000) })).text()).trim(), t: Date.now() }; }
    catch { homeIp = { v: homeIp.v, t: Date.now() }; }
  }
  const r = { ip, conn: st.connection_status, vpn: ip && homeIp.v ? ip !== homeIp.v : null };
  vpnCache[s.id] = { t: Date.now(), r }; return r;
}
// ---------- Where each request really is ----------
// requested (pending) → approved → searching → downloading (with progress) → importing (copied or hardlinked into
// the library) → library (the files are there, Plex or Jellyfin has not found them yet) → available.
// Read straight from Radarr or Sonarr (queue and files) and from Plex and Jellyfin, so it does not wait on Seerr.
async function onMediaServer(x) {
  const tv = x.mediaType === 'tv', id = String(x.mediaId), title = String(x.title || '').trim().toLowerCase(), yr = +x.year || 0;
  const same = (t, y) => String(t || '').trim().toLowerCase() === title && (!yr || !y || Math.abs(+y - yr) <= 1);
  for (const s of db.services.filter(isMS)) { try {
    if (s.type === 'plex') {
      const d = await plexGet(s, `/hubs/search?query=${encodeURIComponent(x.title)}&includeGuids=1&limit=20`);
      const items = (((d.MediaContainer || {}).Hub) || []).flatMap(h => h.Metadata || []).filter(m => m.type === (tv ? 'show' : 'movie'));
      if (items.some(m => (m.Guid || []).some(g => g.id === 'tmdb://' + id) || same(m.title, m.year))) return s.name;
    } else {
      const d = await (await jfGet(s, `/Items?Recursive=true&IncludeItemTypes=${tv ? 'Series' : 'Movie'}&searchTerm=${encodeURIComponent(x.title)}&Fields=ProviderIds&Limit=20`)).json();
      if (((d && d.Items) || []).some(m => String((m.ProviderIds || {}).Tmdb || '') === id || same(m.Name, m.ProductionYear))) return s.name;
    }
  } catch {} }
  return '';
}
// Ask the media servers to look for new files (once per request), so "available" does not wait for their next scan.
async function askScan() {
  for (const s of db.services.filter(isMS)) {
    if (isJF(s)) await jfGet(s, '/Library/Refresh', { method: 'POST' }).catch(() => {});
    else await fetch(s.url.replace(/\/+$/, '') + '/library/sections/all/refresh', { signal: AbortSignal.timeout(8000), headers: { 'X-Plex-Token': s.apiKey || '' } }).catch(() => {});
  }
}
async function stageOf(x, cache) {
  const tv = x.mediaType === 'tv', kind = tv ? 'sonarr' : 'radarr', want = Array.isArray(x.seasons) && x.seasons.length ? x.seasons : null;
  let item = null, svc = null;
  for (const s of db.services.filter(y => y.type === kind)) { try {
    if (tv) { const l = cache[s.id] || (cache[s.id] = await arrGet(s, '/api/v3/series')); item = (Array.isArray(l) ? l : []).find(y => +y.tmdbId === +x.mediaId) || null; }
    else { const l = await arrGet(s, '/api/v3/movie?tmdbId=' + encodeURIComponent(x.mediaId)); item = Array.isArray(l) && l[0] || null; }
    if (item) { svc = s; break; }
  } catch {} }
  if (!item) return { stage: 'approved' };
  const q = await arrGet(svc, tv ? `/api/v3/queue/details?seriesId=${item.id}` : `/api/v3/queue/details?movieId=${item.id}`).catch(() => []);
  const recs = (Array.isArray(q) ? q : (q && q.records) || []).filter(r => !want || want.includes(r.seasonNumber != null ? r.seasonNumber : (r.episode || {}).seasonNumber));
  let have = 0, total = 0;
  if (tv) {
    const full = await arrGet(svc, `/api/v3/series/${item.id}`).catch(() => item);
    for (const se of (full.seasons || [])) if (se.seasonNumber > 0 && (!want || want.includes(se.seasonNumber))) { const st = se.statistics || {}; have += +st.episodeFileCount || 0; total += +st.episodeCount || 0; }
  } else { have = item.hasFile ? 1 : 0; total = 1; }
  const imp = r => /^import/i.test(r.trackedDownloadState || '') || (r.status === 'completed' && r.trackedDownloadState !== 'imported' && !/fail/i.test(r.trackedDownloadState || ''));
  const bad = r => /fail/i.test(r.trackedDownloadState || '') || r.status === 'failed';
  const dl = recs.filter(r => !imp(r) && !bad(r));
  if (total > 0 && have >= total) {
    if (!db.services.some(isMS)) return { stage: 'available' };
    const where = await onMediaServer(x);
    if (where) return { stage: 'available', where };
    if (!x.scanAsked) { x.scanAsked = Date.now(); await askScan(); }
    return { stage: 'library' };
  }
  if (recs.some(imp)) return { stage: 'importing' };
  if (dl.length) {
    const size = dl.reduce((a, r) => a + (+r.size || 0), 0), left = dl.reduce((a, r) => a + (+r.sizeleft || 0), 0);
    return { stage: 'downloading', progress: size > 0 ? Math.max(0, Math.min(1, 1 - left / size)) : 0, eta: cut(dl.map(r => r.timeleft).filter(Boolean).sort().pop() || '', 20), paused: dl.every(r => r.status === 'paused'),
      hashes: [...new Set(dl.map(r => String(r.downloadId || '').toLowerCase()).filter(h => /^[a-f0-9]{40}$/.test(h)))] };
  }
  if (recs.length && recs.every(bad)) return { stage: 'failed' };
  if (have > 0) return { stage: (await onMediaServer(x)) ? 'partial' : 'library' };
  return { stage: 'searching' };
}
// The choices made when asking (monitoring, and when a movie counts as available), set in Sonarr or Radarr once Seerr
// has added the title there. Tried for about two minutes, as Seerr adds it a moment after the request.
// Seerr sends new requests to the folder set as its default for Radarr or Sonarr. After a library was imported into
// another root folder, that default still pointed at the empty starting folder, so requests ended up there. This moves
// Seerr's default to the root folder that holds most of the library. It runs after an import, and once on its own;
// a folder chosen later in Seerr (or at request time) is left alone.
async function seerrFolderFix(kinds = ['radarr', 'sonarr'], force = false) {
  const done = (db.settings.seerrDir = db.settings.seerrDir || {}), out = {};
  for (const sv of db.services.filter(x => x.type === 'seerr')) for (const kind of kinds) { try {
    if (!force && done[sv.id + ':' + kind]) continue;
    const list = await arrGet(sv, `/api/v1/settings/${kind}`);
    const cur = (Array.isArray(list) ? list : []).find(x => x.isDefault && !x.is4k) || (Array.isArray(list) ? list : []).find(x => !x.is4k);
    if (!cur) continue;
    const local = ['127.0.0.1', 'localhost'].includes(String(cur.hostname));
    const a = db.services.find(x => x.type === kind && (() => { try { const u = new URL(x.url); return +(u.port || (u.protocol === 'https:' ? 443 : 80)) === +cur.port && (u.hostname === cur.hostname || (local && x.managed)); } catch { return false; } })());
    if (!a) continue;
    const items = await arrGet(a, kind === 'sonarr' ? '/api/v3/series' : '/api/v3/movie'), n = {};
    for (const x of Array.isArray(items) ? items : []) { const r = String(x.rootFolderPath || String(x.path || '').replace(/\/[^/]+\/?$/, '')).replace(/\/+$/, ''); if (r) n[r] = (n[r] || 0) + 1; }
    const top = Object.keys(n).sort((p2, q) => n[q] - n[p2])[0], now = String(cur.activeDirectory || '').replace(/\/+$/, '');
    done[sv.id + ':' + kind] = Date.now();
    if (!top || top === now || n[top] <= (n[now] || 0)) { out[kind] = 'kept ' + now; continue; }
    const r = await fetch(sv.url.replace(/\/+$/, '') + `/api/v1/settings/${kind}/${cur.id}`, { method: 'PUT', signal: AbortSignal.timeout(20000), headers: { 'X-Api-Key': sv.apiKey || '', 'Content-Type': 'application/json' }, body: JSON.stringify({ ...cur, activeDirectory: top }) });
    if (!r.ok) throw new Error('Seerr returned ' + r.status);
    out[kind] = 'moved to ' + top; audit('GoatMediaStackarr', 'Request folder changed', `${sv.name}, ${kind}: new requests go to ${top} (where most of the library is), not ${now || 'nothing'}`);
  } catch (e) { out[kind] = 'skipped: ' + e.message; } }
  save(); return out;
}
// ---------- Importing finished downloads into the library (Sonarr's and Radarr's own Manual Import) ----------
// What Sonarr or Radarr would do with the files of one download: the movie or episodes each file is, and why not.
const IMPV = /\.(mkv|mp4|m4v|avi|ts|m2ts|wmv|mov|webm)$/i;
async function importLook(sv, q) {
  const l = await ext(sv, '/api/v3/manualimport?' + new URLSearchParams({ ...q, filterExistingFiles: 'true' }));
  return (Array.isArray(l) ? l : []).filter(f => IMPV.test(f.path || f.name || '')).map(f => ({
    path: String(f.path || ''), name: cut(f.relativePath || f.name || String(f.path || '').split('/').pop(), 300), size: +f.size || 0, downloadId: f.downloadId || q.downloadId || '',
    quality: f.quality || null, languages: f.languages || [], releaseGroup: cut(f.releaseGroup, 60), q: cut(((f.quality || {}).quality || {}).name, 40),
    match: sv.type === 'radarr' ? (f.movie ? { id: f.movie.id, title: cut(f.movie.title, 200), year: f.movie.year || '' } : null) : (f.series ? { id: f.series.id, title: cut(f.series.title, 200), year: f.series.year || '' } : null),
    season: f.seasonNumber != null ? +f.seasonNumber : (f.episodes && f.episodes[0] ? f.episodes[0].seasonNumber : null),
    episodes: (f.episodes || []).map(e => ({ id: e.id, season: e.seasonNumber, num: e.episodeNumber, title: cut(e.title, 120) })),
    why: (f.rejections || []).map(x => cut(x.reason || x.message || x, 200)).filter(Boolean) }));
}
const importReady = f => f.match && !f.why.length && (f.episodes.length || f.season == null && f.match);
// Tells Sonarr or Radarr to import these files. mode: copy (keeps a torrent seeding; a hardlink when it can) or move.
async function importRun(sv, files, mode = 'copy') {
  const tv = sv.type === 'sonarr';
  const body = { name: 'ManualImport', importMode: mode === 'move' ? 'move' : 'copy', files: files.map(f => ({ path: f.path, ...(tv ? { seriesId: f.id, episodeIds: f.episodeIds } : { movieId: f.id }),
    quality: f.quality, languages: f.languages, releaseGroup: f.releaseGroup || '', ...(f.downloadId ? { downloadId: f.downloadId } : {}) })) };
  return ext(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify(body) });
}
const arrHint = cat => /tv|show|series|sonarr|anime/i.test(cat || '') ? 'sonarr' : /movie|film|radarr/i.test(cat || '') ? 'radarr' : '';
// Downloads Sonarr or Radarr could not import: an alert once for each, with their reason (Settings → Alerts →
// "Download failed to import"), and a line on the bell. Downloads → the download → Import to library fixes it by hand.
const importBlocked = r => r.trackedDownloadState === 'importBlocked' || r.trackedDownloadState === 'importFailed'
  || (/^import/i.test(r.trackedDownloadState || '') && r.trackedDownloadStatus === 'warning') || (r.status === 'completed' && r.trackedDownloadStatus === 'warning');
async function importFailCheck() {
  const seen = db.importFails || (db.importFails = {}), now = Date.now();
  if (db.importDone) delete db.importDone; if (db.settings.autoImport) delete db.settings.autoImport;
  // Alert channels set up before this alert existed get it ticked once.
  if (!db.settings.importFailAdded) { for (const c of ((db.alerts || {}).channels || [])) if (Array.isArray(c.events) && !c.events.includes('importFailed')) c.events.push('importFailed'); db.settings.importFailAdded = now; save(); }
  // Only the download categories ticked under Settings → Download rules (none ticked: every category).
  const cats = (db.settings.importAlertCats || []).map(c => String(c).toLowerCase());
  let catOf = null;
  const category = async id => {
    if (!catOf) { catOf = {}; for (const q of db.services.filter(x => x.type === 'qbittorrent')) { try { for (const t of (await qb(q, '/api/v2/torrents/info')) || []) catOf[String(t.hash || '').toUpperCase()] = String(t.category || ''); } catch {} } }
    return catOf[String(id || '').toUpperCase()];
  };
  for (const a of db.services.filter(x => ['sonarr', 'radarr'].includes(x.type))) {
    let recs; try { recs = ((await ext(a, '/api/v3/queue?page=1&pageSize=500&includeUnknownSeriesItems=true&includeUnknownMovieItems=true&includeSeries=true&includeMovie=true')) || {}).records || []; } catch { continue; }
    for (const r of recs) {
      if (!importBlocked(r)) continue;
      const k = a.id + ':' + String(r.downloadId || r.id);
      if (seen[k]) { seen[k].last = now; continue; }
      if (cats.length) {
        // Usenet downloads (and torrents not in qBittorrent) have no category here: "(no category)" covers them.
        const c = (await category(r.downloadId)) || '';
        if (!cats.includes(c.toLowerCase() || '(no category)')) { seen[k] = { at: now, last: now, quiet: true }; continue; }
      }
      const why = cut([...new Set((r.statusMessages || []).flatMap(x => (x.messages && x.messages.length ? x.messages : [x.title])).filter(Boolean))].slice(0, 3).join('; ') || r.errorMessage || 'no reason given', 300);
      const name = (r.movie && r.movie.title) || (r.series && r.series.title) || cut(r.title, 120);
      seen[k] = { at: now, last: now, title: cut(r.title, 200), app: a.name, why };
      feed('@admins', 'problem', `${a.name} could not import ${name}`, `${cut(r.title, 160)}: ${why}. Open Downloads to import it by hand or remove it.`, 'downloads');
      notify('importFailed', `Couldn't import ${name}`, `${a.name} could not import ${cut(r.title, 160)}: ${why}. Open Downloads to import it by hand, or remove it.`, null, { title: cut(r.title, 200), reason: why, app: a.name }).catch(() => {});
    }
  }
  // Forgotten a week after it left the queue (imported by hand, removed, or fixed).
  for (const k of Object.keys(seen)) if (now - seen[k].last > 7 * DAY) delete seen[k];
  save();
}

// ---------- Suggestions: anyone can suggest something for GoatMediaStackarr and vote; an admin sends them on to the
// project's GitHub Issues (with a token in one go, or by opening GitHub's new-issue page already filled in).
const SUG_KINDS = { feature: 'Feature', bug: 'Bug', other: 'Other' };
const SUG_REPO = 'bdlnaredi/goatmediastackarr';
const sugCfg = () => ({ repo: SUG_REPO, token: '', names: false, ...(db.settings.suggest || {}) });
const sugOut = (x, u) => ({ id: x.id, title: x.title, body: x.body, kind: x.kind, at: x.at, status: x.status, issue: x.issue || null, votes: (x.votes || []).length,
  voted: (x.votes || []).includes(u.id), mine: x.uid === u.id, user: u.role === 'admin' || x.uid === u.id ? x.user : undefined });
function sugIssue(x) {
  const c = sugCfg();
  const title = `[${SUG_KINDS[x.kind] || 'Suggestion'}] ${x.title}`;
  const body = `${x.body || '_No details given._'}\n\n---\nSuggested ${c.names ? 'by ' + x.user + ' ' : ''}through GoatMediaStackarr ${VERSION} on ${new Date(x.at).toISOString().slice(0, 10)}` +
    ((x.votes || []).length ? ` · ${(x.votes || []).length} ${(x.votes || []).length === 1 ? 'person wants' : 'people want'} this` : '') + '.';
  return { title: cut(title, 250), body: cut(body, 6000), labels: [x.kind === 'bug' ? 'bug' : 'enhancement'] };
}
const sugLink = x => { const i = sugIssue(x); return `https://github.com/${sugCfg().repo}/issues/new?` + new URLSearchParams({ title: i.title, body: i.body, labels: i.labels.join(',') }).toString(); };
async function sugSend(x) {
  const c = sugCfg(); if (!c.token) throw new Error('Add a GitHub token first (Suggestions → GitHub)');
  const r = await fetch((process.env.GITHUB_API || 'https://api.github.com') + `/repos/${c.repo}/issues`, { method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + c.token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'GoatMediaStackarr', 'X-GitHub-Api-Version': '2022-11-28' },
    body: JSON.stringify(sugIssue(x)) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 401 ? 'GitHub did not accept the token' : r.status === 404 ? `GitHub has no ${c.repo}, or the token cannot reach it` : r.status === 410 ? 'Issues are turned off on that repository' : (d.message || 'GitHub said ' + r.status));
  x.issue = { number: d.number, url: d.html_url }; x.status = 'sent'; return x.issue;
}
// How big a request will be: its running time (a movie, or every episode of the seasons asked for) times the megabytes
// a minute that Radarr or Sonarr allows for the quality it will be grabbed at (the profile's cutoff). A guess, shown before sending.
const RES_MBMIN = r => r >= 2160 ? 70 : r >= 1080 ? 25 : r >= 720 ? 14 : 8;
async function sizeEstimate(seerr, type, id, seasons, profileId) {
  const d = await arrGet(seerr, `/api/v1/${type}/${id}`), tv = type === 'tv';
  const all = tv ? (d.seasons || []).filter(x => +x.seasonNumber > 0) : [], want = seasons && seasons.length ? all.filter(x => seasons.includes(+x.seasonNumber)) : all;
  const episodes = tv ? want.reduce((a, x) => a + (+x.episodeCount || 0), 0) : 0, per = tv ? +((d.episodeRunTime || [])[0]) || 45 : +d.runtime || 110, minutes = tv ? per * episodes : per;
  const arrSvc = db.services.find(x => x.type === (tv ? 'sonarr' : 'radarr'));
  let pid = +profileId || 0, quality = '', res = 1080, mbmin = 0;
  if (!pid) { const l = await arrGet(seerr, `/api/v1/service/${tv ? 'sonarr' : 'radarr'}`).catch(() => []); const sv = (Array.isArray(l) ? l : []).find(x => x.isDefault && !x.is4k) || (Array.isArray(l) ? l : [])[0]; pid = sv ? +sv.activeProfileId || 0 : 0; }
  if (arrSvc) try {
    const [profs, defs] = await Promise.all([arrGet(arrSvc, '/api/v3/qualityprofile'), arrGet(arrSvc, '/api/v3/qualitydefinition').catch(() => [])]);
    const pr = (Array.isArray(profs) ? profs : []).find(x => x.id === pid) || (Array.isArray(profs) ? profs : [])[0];
    if (pr) {
      const flat = []; const walk = (l, grp) => (l || []).forEach(it => { if (it.quality) flat.push({ ...it.quality, grp, allowed: it.allowed !== false }); if (it.items && it.items.length) walk(it.items, it.id); });
      walk(pr.items);
      const cut0 = flat.filter(x => x.id === pr.cutoff || x.grp === pr.cutoff).sort((a, b) => (b.resolution || 0) - (a.resolution || 0))[0] || flat.filter(x => x.allowed).sort((a, b) => (b.resolution || 0) - (a.resolution || 0))[0];
      if (cut0) { quality = cut0.name || ''; res = +cut0.resolution || res;
        const qd = (Array.isArray(defs) ? defs : []).find(x => x.quality && x.quality.id === cut0.id);
        if (qd) mbmin = +qd.preferredSize || (+qd.maxSize && +qd.maxSize < 1000 ? (+qd.minSize + +qd.maxSize) / 2 : 0); }
      else { const n = String(pr.name || ''); quality = n; res = /2160|4k|uhd|ultra/i.test(n) ? 2160 : /720/.test(n) ? 720 : /480|sd\b/i.test(n) ? 480 : 1080; }
    }
  } catch {}
  if (!(mbmin > 0)) mbmin = RES_MBMIN(res);
  const date = String(d.releaseDate || d.firstAirDate || '');
  return { bytes: Math.round(minutes * mbmin * 1048576), minutes, episodes, quality: cut(quality, 60), rating: Math.round((+d.voteAverage || 0) * 10) / 10, year: +date.slice(0, 4) || 0, type };
}
// Request rules: a request that fits one of them is approved without waiting for an admin.
const reqRules = () => (db.reqRules && Array.isArray(db.reqRules.rules) ? db.reqRules.rules : []);
const reqRuleFor = (u, e) => e && reqRules().find(r => (!r.users || !r.users.length || r.users.includes(u.id)) && (r.kind === 'any' || r.kind === e.type)
  && (!r.minRating || e.rating >= r.minRating) && (!r.maxGb || e.bytes <= r.maxGb * 1e9) && (!r.minYear || e.year >= r.minYear)) || null;

// What one person started in Plex and has not finished, from Tautulli's history (Plex itself only tells the owner).
async function tautContinue(u) {
  const tt = db.services.find(x => x.type === 'tautulli'); if (!tt) return [];
  const names = [u.name, u.plex && u.plex.name, u.plexName].filter(Boolean).map(x => String(x).trim().toLowerCase());
  const t = async (cmd, extra = '') => { const r = await fetch(`${tt.url.replace(/\/+$/, '')}/api/v2?apikey=${encodeURIComponent(tt.apiKey || '')}&cmd=${cmd}${extra}`, { signal: AbortSignal.timeout(8000) }); return ((await r.json()).response || {}).data; };
  const who = ((await t('get_users')) || []).find(x => names.includes(String(x.username || '').trim().toLowerCase()) || names.includes(String(x.friendly_name || '').trim().toLowerCase()));
  if (!who) return [];
  const h = ((await t('get_history', `&user_id=${encodeURIComponent(who.user_id)}&length=60`)) || {}).data || [], seen = new Set(), out = [];
  for (const x of h) {
    const k = String(x.rating_key || ''), show = x.media_type === 'episode' ? String(x.grandparent_rating_key || '') : '';
    if (!k || seen.has(k) || (show && seen.has('s' + show))) continue; seen.add(k); if (show) seen.add('s' + show);
    const pc = +x.percent_complete || 0; if (+x.watched_status >= 1 || pc < 3 || pc >= 90) continue;
    out.push({ title: cut(x.media_type === 'episode' ? x.grandparent_title : x.title, 120), sub: x.media_type === 'episode' ? `S${pad2(x.parent_media_index)}E${pad2(x.media_index)} ${cut(x.title, 80)}` : String(x.year || ''),
      thumb: String(x.media_type === 'episode' ? x.grandparent_thumb || x.thumb || '' : x.thumb || ''), key: k, progress: pc / 100 });
    if (out.length >= 16) break;
  }
  return out;
}

async function applyArrOpts(x) {
  const o = x.opts || {}, tv = x.mediaType === 'tv', kind = tv ? 'sonarr' : 'radarr';
  for (let i = 0; i < 12; i++) {
    await new Promise(r => setTimeout(r, i ? +process.env.REQ_OPTS_MS || 10000 : 1500));
    for (const s of db.services.filter(y => y.type === kind)) { try {
      const l = await arrGet(s, tv ? '/api/v3/series' : '/api/v3/movie'), it = (Array.isArray(l) ? l : []).find(y => +y.tmdbId === +x.mediaId);
      if (!it) continue;
      if (tv) { if (o.monitor) await ext(s, '/api/v3/seasonpass', { method: 'POST', body: JSON.stringify({ series: [{ id: it.id, monitored: o.monitor !== 'none' }], monitoringOptions: { monitor: o.monitor } }) }); }
      else {
        const mv = await arrGet(s, '/api/v3/movie/' + it.id);
        if (o.monitor != null) mv.monitored = !!o.monitor; if (o.minAvail) mv.minimumAvailability = o.minAvail;
        await ext(s, '/api/v3/movie/' + it.id, { method: 'PUT', body: JSON.stringify(mv) });
      }
      x.optsApplied = Date.now(); save(); return true;
    } catch {} }
  }
  return false;
}
// Asks Sonarr for one episode: monitored, then searched for (an episode not out yet is grabbed when it airs).
async function episodeAdd(sv, x) {
  await ext(sv, '/api/v3/episode/monitor', { method: 'PUT', body: JSON.stringify({ episodeIds: [x.episode.id], monitored: true }) });
  await ext(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify({ name: 'EpisodeSearch', episodeIds: [x.episode.id] }) }).catch(() => {});
}
// Approving a waiting request (by an admin, or by itself when enough people want it).
// add: the request handler's Seerr call (it signs in as the person asking).
async function approveReq(x, add) {
  const s = db.services.find(y => y.id === x.sid); if (!s) throw new Error(x.episode ? 'That Sonarr was removed' : 'That Seerr service was removed');
  if (x.episode) await episodeAdd(s, x); else { const sr = await add(s, x); x.seerrId = sr && sr.id; }
  x.status = 'approved'; x.stage = 'approved'; mon.reqT = 0;
}
const VOTES = require('./lib/votes');
const votingOf = () => ({ on: ((db.settings || {}).voting || {}).on !== false, auto: Math.min(20, Math.max(0, +((db.settings || {}).voting || {}).auto || 0)) });
// Enough votes: approved by itself, and everyone who wants it hears.
async function voteApprove(x, add) {
  const v = votingOf(); if (!v.on || !VOTES.autoApproves(x, v.auto)) return false;
  try { await approveReq(x, add); } catch { return false; }
  x.byVotes = true; save(); audit('GoatMediaStackarr', 'Approved a request by votes', `${x.title} (${VOTES.wantsOf(x)} people want it)`);
  for (const u of [x.uid, ...(x.votes || [])]) notifyUser(userOf(u), 'Request approved', `${x.title} will be downloaded: ${VOTES.wantsOf(x)} people want it.`, 'reqstatus', `title:${x.mediaType}:${x.mediaId}`).catch(() => {});
  feed('@admins', 'request', 'Approved by votes', `${x.title}: ${VOTES.wantsOf(x)} people want it`, 'requests', x.id);
  return true;
}
async function refreshRequests() {
  const open = db.requests.filter(x => x.status === 'approved' && x.stage !== 'available' && x.stage !== 'declined').slice(-40); let changed = false;
  const cache = {};
  if (open.some(x => x.mediaType === 'tv')) await Promise.all(db.services.filter(y => y.type === 'sonarr').map(async y => { cache[y.id] = await arrGet(y, '/api/v3/series').catch(() => []); }));
  await Promise.all(open.map(async x => { try {
    if (x.episode) {
      const sv = db.services.find(y => y.id === x.sid); if (!sv) return;
      const e = await arrGet(sv, '/api/v3/episode/' + x.episode.id).catch(() => null); if (!e) return;
      const q = e.hasFile ? null : ((await arrGet(sv, '/api/v3/queue?pageSize=200').catch(() => ({}))).records || []).find(r => r.episodeId === x.episode.id);
      const stage = e.hasFile ? 'available' : q ? 'downloading' : 'approved', progress = q && q.size ? Math.round((1 - q.sizeleft / q.size) * 100) : undefined;
      if (stage !== x.stage || progress !== x.progress) { x.stage = stage; x.progress = progress; changed = true; }
      if (stage === 'available' && !x.toldReady) { x.toldReady = Date.now(); changed = true; await notifyUser(userOf(x.uid), 'Ready to watch', `${x.title} is now available.`, 'ready', `title:tv:${x.mediaId}`).catch(() => {}); }
      return;
    }
    // Seerr still has the last word on a declined request.
    const sv = x.seerrId && db.services.find(y => y.id === x.sid);
    if (sv) { const r = await fetch(sv.url.replace(/\/+$/, '') + '/api/v1/request/' + x.seerrId, { signal: AbortSignal.timeout(8000), headers: { 'X-Api-Key': sv.apiKey } }).catch(() => null);
      const d = r && r.ok ? await r.json().catch(() => null) : null; if (d && d.status === 3) { x.stage = 'declined'; changed = true; return; }
      if (d && (d.media || {}).status === 5 && !db.services.some(y => y.type === (x.mediaType === 'tv' ? 'sonarr' : 'radarr'))) { x.stage = 'available'; changed = true; return; } }
    const st = await stageOf(x, cache);
    const before = JSON.stringify([x.stage, x.progress, x.eta, x.where]);
    if (st.stage === 'failed' && x.stage !== 'failed') notifyUser(userOf(x.uid), 'Download failed', `${x.title} could not be downloaded. It is being looked for again.`, 'reqstatus', 'requests').catch(() => {});
    x.stage = st.stage; x.progress = st.progress; x.eta = st.eta || undefined; x.where = st.where || undefined; x.paused = st.paused || undefined; x.checked = Date.now();
    if (JSON.stringify([x.stage, x.progress, x.eta, x.where]) !== before) changed = true;
    // Wanted by two or more people: its download goes to the front of qBittorrent's queue (once for each download).
    if (st.stage === 'downloading' && VOTES.wantsOf(x) >= 2 && (st.hashes || []).some(h => !(x.bumped || []).includes(h))) {
      const fresh = st.hashes.filter(h => !(x.bumped || []).includes(h));
      for (const q of db.services.filter(y => y.type === 'qbittorrent')) await qb(q, '/api/v2/torrents/topPrio', { hashes: fresh.join('|') }).catch(() => {});
      x.bumped = [...(x.bumped || []), ...fresh].slice(-10); changed = true;
    }
    if (st.stage === 'available' && !x.toldReady) { x.toldReady = Date.now();
      for (const v of x.votes || []) notifyUser(userOf(v), 'Ready to watch', `${x.title}, which you voted for, is now available${st.where ? ' on ' + st.where : ''}.`, 'ready', `title:${x.mediaType}:${x.mediaId}`).catch(() => {});
      await notifyUser(userOf(x.uid), 'Ready to watch', `${x.title} is now available${st.where ? ' on ' + st.where : ''}.`, 'ready', `title:${x.mediaType}:${x.mediaId}`).catch(() => {}); notify('available', 'Ready to watch', `${x.title} (asked for by ${x.user}) is now available${st.where ? ' on ' + st.where : ''}.`).catch(() => {}); }
  } catch {} }));
  if (changed) save();
}
// Watchlists: someone whose movie or show has just come into the library hears about it, once.
async function watchTick() {
  const open = (db.watchlist || []).filter(w => !w.told); if (!open.length) return;
  const idx = await libIndex(); let changed = false;
  for (const w of open) {
    const e = idx[w.type].get(w.id); if (!(e && e.size > 0)) continue;
    w.told = Date.now(); changed = true;
    // A request for it already says "Ready to watch"; only say it here when there was none.
    if (db.requests.some(r => r.uid === w.uid && r.mediaType === w.type && +r.mediaId === w.id && r.toldReady)) continue;
    await notifyUser(userOf(w.uid), 'On your watchlist', `${w.title} is now in the library.`, 'ready', `title:${w.type}:${w.id}`).catch(() => {});
  }
  if (changed) save();
}
// ---------- Streaming data: how much each person streams from Plex and Jellyfin, per calendar month ----------
// Every check (MONITOR_MS, 30 seconds) adds bitrate × time for each stream that is playing. A person over their monthly
// limit has their streams stopped with a message saying why; it starts again on the 1st. Admins are never limited,
// and a media-server account that matches no profile here is counted but not limited.
// ---------- Data per day: how much was downloaded and uploaded each day ----------
// qBittorrent counts bytes since it started; each look adds what is new to today's total (a restart of qBittorrent
// starts its count again from zero, which is taken as all new). Usenet comes from SABnzbd's own day-by-day numbers.
// Speed test: a small file for the delay, then 25 MB down and 8 MB up, through the VPN (the site helper, a VPN app) or not.
const SPEED = () => (process.env.SPEEDTEST_URL || 'https://speed.cloudflare.com').replace(/\/+$/, '');
async function speedRun(viaVpn) {
  const get = async (url, o = {}) => { if (viaVpn) return siteFetch({ vpn: true }, url, o); const r = await fetch(url, { ...o, signal: AbortSignal.timeout(90000) }); return { status: r.status, body: r.body }; };
  const ok = r => { if (r.status >= 400) throw new Error('The speed test site answered ' + r.status); return r; };
  let t = Date.now(); await readAll(ok(await get(SPEED() + '/__down?bytes=0')).body); const ping = Date.now() - t;
  t = Date.now(); const got = (await readAll(ok(await get(SPEED() + '/__down?bytes=25000000')).body)).length, ds = Math.max(0.001, (Date.now() - t) / 1000);
  const up = Buffer.alloc(8e6, 97); t = Date.now(); await readAll(ok(await get(SPEED() + '/__up', { method: 'POST', body: up, headers: { 'Content-Type': 'application/octet-stream' } })).body); const us = Math.max(0.001, (Date.now() - t) / 1000);
  return { ping, down: Math.round(got * 8 / ds), up: Math.round(up.length * 8 / us) };
}
// Port forwarding: when the VPN is up with port forwarding on, but qBittorrent is firewalled (or no port was given) for
// three checks in a row, the admins hear about it; and again when it works.
async function pfTick() {
  if (!GOAT_MANAGED || !goatSettings) return;
  const v = goatRead(path.join(GOAT_RUN, 'vpn.json')) || {}, pf = String(goatSettings.effectiveEnv().VPN_PORT_FORWARD || 'off').toLowerCase();
  const st = mon.pf = mon.pf || { bad: 0, told: false };
  if (!v.enabled || v.state !== 'up' || !['pia', 'natpmp'].includes(pf)) { st.bad = 0; return; }
  const q = db.services.find(x => x.managed === 'qbittorrent'); if (!q) return;
  const d = await qb(q, '/api/v2/transfer/info').catch(() => null); if (!d) return;
  const broken = !v.port || d.connection_status === 'firewalled';
  if (broken) {
    if (++st.bad >= 3 && !st.told) { st.told = true; const why = !v.port ? 'The VPN did not give a forwarded port.' : `qBittorrent is firewalled on port ${v.port}: other people cannot connect to it, so torrents are slower.`;
      feed('@admins', 'problem', 'Forwarded port not working', why, 'stack'); await notify('vpn', 'Forwarded port not working', why + ' Restarting the VPN on the Stack page usually gets a new one.'); }
  } else { if (st.told) { feed('@admins', 'info', 'Forwarded port working again', `Port ${v.port}`, 'stack'); await notify('vpn', 'Forwarded port working again', `qBittorrent is reachable again on port ${v.port}.`); } st.bad = 0; st.told = false; }
}
// Unraid's disks and parity: a disk too hot, a disk Unraid marks as disabled, wrong or missing, new read/write errors,
// SMART that is not OK, and a parity check that finishes. Each problem is told once, and again only after it was fine.
const DISK_BAD = { DISK_DSBL: 'disabled', DISK_DSBL_NEW: 'disabled (new disk)', DISK_INVALID: 'invalid', DISK_WRONG: 'the wrong disk for its slot', DISK_NP_MISSING: 'missing' };
async function unraidHealthTick() {
  const lim = (db.alerts && db.alerts.diskTemp) || 55;
  for (const s of db.services.filter(x => x.type === 'unraid')) {
    const uh = mon.uh = mon.uh || {}, st = uh[s.id] = uh[s.id] || { hot: {}, bad: {}, err: {}, smart: {}, parity: null };
    let a;
    try { a = (await gql(s, '{ array { parityCheckStatus { status progress errors running } disks { name temp status numErrors critical } parities { name temp status numErrors critical } caches { name temp status numErrors critical } } }')).array; }
    catch { try { a = (await gql(s, '{ array { parityCheckStatus { status progress errors running } disks { name temp status } parities { name temp status } caches { name temp status } } }')).array; } catch { continue; } }
    if (!a) continue;
    const tell = async (title, body, pr) => { feed('@admins', 'problem', title, body, 'unraid'); await notify('disk', title, body, undefined, { server: s.name, ...pr }).catch(() => {}); };
    const all = [...(a.parities || []).map(d => ({ ...d, role: 'parity' })), ...(a.disks || []).map(d => ({ ...d, role: 'data' })), ...(a.caches || []).map(d => ({ ...d, role: 'cache' }))];
    for (const d of all) {
      const n = cut(d.name, 40); if (!n) continue;
      const crit = +d.critical > 0 ? +d.critical : lim, t = +d.temp || 0;
      if (t >= crit && !st.hot[n]) { st.hot[n] = 1; await tell(`${n} is too hot`, `${n} is at ${t} °C (the alert is at ${crit} °C). Check the fans and the airflow.`, { disk: n, temp: t, problem: 'hot' }); }
      else if (t > 0 && t <= crit - 3) st.hot[n] = 0;
      const bad = DISK_BAD[d.status];
      if (bad && !st.bad[n]) { st.bad[n] = 1; await tell(`${n} has a problem`, `Unraid says ${n}${d.role === 'cache' ? ' (cache)' : d.role === 'parity' ? ' (parity)' : ''} is ${bad}.`, { disk: n, problem: d.status }); }
      else if (!bad) st.bad[n] = 0;
      if (d.numErrors != null) { const e = +d.numErrors || 0; if (st.err[n] != null && e > st.err[n]) await tell(`${n} has errors`, `${n} has ${e} read/write error${e === 1 ? '' : 's'} (${e - st.err[n]} new). A failing disk or cable shows this first.`, { disk: n, problem: 'errors' }); st.err[n] = e; }
    }
    try {
      for (const d of ((await gql(s, '{ disks { name device smartStatus } }')).disks || [])) {
        const n = cut(d.name || d.device, 60), v = String(d.smartStatus || '').toUpperCase(), bad = v && v !== 'OK' && v !== 'UNKNOWN';
        if (bad && !st.smart[n]) { st.smart[n] = 1; await tell(`SMART warning for ${n}`, `The disk's own health check (SMART) says ${v.toLowerCase()} for ${n}. Plan to replace it.`, { disk: n, problem: 'smart' }); }
        else if (!bad) st.smart[n] = 0;
      }
    } catch {}
    const p = a.parityCheckStatus || {}, was = st.parity; st.parity = { running: !!p.running };
    if (was && was.running && !p.running) {
      const e = +p.errors || 0;
      if (e > 0) await tell('Parity check found errors', `The parity check finished with ${e} error${e === 1 ? '' : 's'}.`, { problem: 'parity' });
      else { feed('@admins', 'info', 'Parity check finished', 'No errors', 'unraid'); await notify('disk', 'Parity check finished', 'The parity check finished with no errors.', undefined, { server: s.name, problem: 'parity' }).catch(() => {}); }
    }
  }
}
/** This month of the data plan: since the last renewal day (or the reset, if that was later), what came in and went out.
 *  [usenet]: Usenet bytes per day (SABnzbd's or NZBGet's own count). null when no plan is set. */
function dataPlan(t, usenet = {}, now = new Date()) {
  const plan = (db.settings || {}).dataPlan;
  if (!plan || !plan.day) return null;
  const at = (y, m) => new Date(y, m, Math.min(plan.day, new Date(y, m + 1, 0).getDate()), 12);
  let start = at(now.getFullYear(), now.getMonth());
  if (dayKey(start.getTime()) > dayKey(now.getTime())) start = at(now.getFullYear(), now.getMonth() - 1);
  let from = dayKey(start.getTime());
  if (plan.start && plan.start > from) from = plan.start;
  const next = at(start.getFullYear(), start.getMonth() + 1);
  let dl = 0, ul = 0, n = 0;
  for (const d = new Date(from + 'T12:00'); dayKey(d.getTime()) <= dayKey(now.getTime()); d.setDate(d.getDate() + 1)) {
    const k = dayKey(d.getTime()), e = (t.days || {})[k] || {};
    dl += e.d || 0; ul += e.u || 0; n += usenet[k] || 0;
  }
  // The reset day counts only from the moment of the reset.
  if (plan.start === from && plan.offset) { dl -= plan.offset.d || 0; ul -= plan.offset.u || 0; n -= plan.offset.n || 0; }
  return { day: plan.day, from, renews: dayKey(next.getTime()), dl: Math.max(0, dl) + Math.max(0, n), ul: Math.max(0, ul), usenet: Math.max(0, n),
    daysIn: Math.round((new Date(dayKey(now.getTime()) + 'T12:00') - new Date(from + 'T12:00')) / 864e5) + 1 };
}
async function trafficTick() {
  const tr = db.traffic || (db.traffic = { last: {}, days: {} }), k = dayKey();
  let changed = false;
  for (const s of db.services.filter(x => x.type === 'qbittorrent' || tclients.TYPES.includes(x.type))) {
    let d, u;
    try { if (s.type === 'qbittorrent') { const ti = await qb(s, '/api/v2/transfer/info'); d = +ti.dl_info_data || 0; u = +ti.up_info_data || 0; }
      else { const c = tclients.clientFor(s); if (!c.totals) continue; ({ d, u } = await c.totals()); } } catch { continue; }
    const l = tr.last[s.id];
    tr.last[s.id] = { d, u, at: Date.now() };
    if (!l) { changed = true; continue; }   // the first look only notes where the counters are
    const dd = d >= l.d ? d - l.d : d, du = u >= l.u ? u - l.u : u;
    if (dd || du) { const e = tr.days[k] || (tr.days[k] = { d: 0, u: 0 }); e.d += dd; e.u += du; changed = true; }
  }
  const keys = Object.keys(tr.days).sort(); for (const x of keys.slice(0, Math.max(0, keys.length - 400))) delete tr.days[x];
  if (changed && Date.now() - (tr.saved || 0) > 300000) { tr.saved = Date.now(); save(); }
}
const monthKey = (t = Date.now()) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const streamCfg = () => { const c = db.settings.stream || {}; return { defaultGb: c.defaultGb == null ? 100 : +c.defaultGb, wanOnly: !!c.wanOnly }; };
const limitGb = v => { const n = Math.round((+v || 0) * 1000) / 1000; return n > 0 ? Math.min(n, 1e6) : 0; };
const streamLimitOf = u => !u || u.role === 'admin' ? 0 : u.streamLimit != null ? +u.streamLimit : streamCfg().defaultGb;
const streamOwner = name => {
  const n = String(name || '').trim().toLowerCase(); if (!n) return null;
  const is = x => x && String(x).trim().toLowerCase() === n;
  return db.users.find(u => is(u.plex && u.plex.name) || is(u.plexName)) || db.users.find(u => is(u.name)) || null;
};
const streamUsed = (e, cfg = streamCfg()) => e ? (cfg.wanOnly ? e.w : e.b) || 0 : 0;
const streamOf = (u, month = monthKey()) => ((db.streamUse || {})[month] || {})[u.id] || null;
const nextMonth = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(); };
const streamSeen = {}, streamStopped = {};
let streamSavedAt = 0;
async function stopStream(s, x, why, header = 'Streaming limit reached') {
  if (isJF(s)) {
    await jfGet(s, `/Sessions/${x.id}/Message`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ Header: header, Text: why, TimeoutMs: 15000 }) }).catch(() => {});
    await jfGet(s, `/Sessions/${x.id}/Playing/Stop`, { method: 'POST' });
  } else {
    const r = await fetch(s.url.replace(/\/+$/, '') + `/status/sessions/terminate?sessionId=${encodeURIComponent(x.id)}&reason=${encodeURIComponent(why)}`, { signal: AbortSignal.timeout(8000), headers: { 'X-Plex-Token': s.apiKey || '' } });
    if (!r.ok) throw new Error('Plex returned ' + r.status + (r.status === 401 || r.status === 403 ? ' (stopping streams needs Plex Pass on the server account)' : ''));
  }
}
// ---------- Fair sharing of your upload: remote streams come first. Downloads (seeding) get what the streams leave of
// your internet upload, and Plex is told your upload speed so it fits remote streams into it.
const fsCfg = () => db.settings.fairShare || {};
async function plexPref(s, id) { const l = (((await plexGet(s, '/:/prefs')).MediaContainer || {}).Setting || []); const x = l.find(y => y.id === id); return x ? x.value : undefined; }
async function setPlexPref(s, id, v) { const r = await fetch(s.url.replace(/\/+$/, '') + `/:/prefs?${encodeURIComponent(id)}=${encodeURIComponent(v)}`, { method: 'PUT', signal: AbortSignal.timeout(10000), headers: { 'X-Plex-Token': s.apiKey || '' } }); if (!r.ok) throw new Error('Plex answered ' + r.status); }
const fsLive = { streams: 0, limit: 0, at: 0 };
async function fairShareTick() {
  const c = fsCfg(), orig = c.orig || {}, porig = c.plexOrig || {}, qbs = db.services.filter(x => x.type === 'qbittorrent'), pls = db.services.filter(x => x.type === 'plex' && x.apiKey);
  const C = Math.round((+c.upMbps || 0) * 1000);   // kbit/s
  if (!c.on || !(C > 0)) {
    // Off: what it changed goes back.
    if (Object.keys(orig).length || Object.keys(porig).length) {
      for (const s of qbs) if (s.id in orig) try { await qb(s, '/api/v2/transfer/setUploadLimit', { limit: String(orig[s.id] || 0) }); } catch {}
      for (const s of pls) if (s.id in porig) try { await setPlexPref(s, 'WanTotalMaxUploadRate', porig[s.id]); } catch {}
      db.settings.fairShare = { ...c, orig: {}, plexOrig: {}, last: {} }; save(); audit('GoatMediaStackarr', 'Fair sharing of upload off', 'upload limits put back');
    }
    fsLive.streams = 0; fsLive.limit = 0; return;
  }
  // Plex: your upload speed, so it keeps remote streams inside it (90% of it).
  if (c.plex !== false) for (const s of pls) try {
    if (!(s.id in porig)) { porig[s.id] = String((await plexPref(s, 'WanTotalMaxUploadRate')) ?? '0'); db.settings.fairShare.plexOrig = porig; save(); }
    const want = String(Math.round(C * 0.9)); if ((c.plexSet || {})[s.id] !== want) { await setPlexPref(s, 'WanTotalMaxUploadRate', want); db.settings.fairShare.plexSet = { ...(c.plexSet || {}), [s.id]: want }; save(); }
  } catch {}
  // What remote streams use now.
  let streams = 0;
  for (const s of db.services.filter(isMS)) { let l = []; try { l = await mediaSessions(s); } catch { continue; }
    for (const x of l) if (['playing', 'buffering'].includes(x.state) && (x.where === 'wan' || x.where === 'remote')) streams += +x.kbps || 0; }
  const floor = Math.max(500, C * 0.05), room = streams > 0 ? Math.max(floor, C * 0.9 - streams * 1.15) : 0;   // 0 = no limit of ours
  fsLive.streams = streams; fsLive.limit = room; fsLive.at = Date.now();
  const last = c.last || {};
  for (const s of qbs) try {
    if (!(s.id in orig)) { orig[s.id] = Number(await qb(s, '/api/v2/transfer/uploadLimit')) || 0; db.settings.fairShare.orig = orig; save(); }
    const own = orig[s.id] || 0, target = room ? Math.round(Math.min(room * 125, own || Infinity)) : own;   // bytes/s; never above your own limit
    const cur = last[s.id]; if (cur != null && (cur === target || (cur && target && Math.abs(cur - target) / cur < 0.1))) continue;
    await qb(s, '/api/v2/transfer/setUploadLimit', { limit: String(target) }); last[s.id] = target; db.settings.fairShare.last = last; save();
  } catch {}
}
// The profiles' stream rules (bedtime, how many screens at once, highest quality) for the people you share Plex with.
const paFirst = {};
async function paStreams(s, list) {
  const cfg = paCfg(), who = new Map((paState().people || []).filter(x => x.profile && x.state !== 'skip').map(x => [String(x.id), x]));
  const byId = id => id === 'default' ? cfg.def : cfg.profiles.find(p => p.id === id), now = Date.now(), per = new Map();
  for (const x of list) { if (!x.id || !x.userId || !who.has(x.userId) || !['playing', 'buffering'].includes(x.state)) continue;
    const k = s.id + ':' + x.id; paFirst[k] = paFirst[k] || now; (per.get(x.userId) || per.set(x.userId, []).get(x.userId)).push(x); }
  for (const k of Object.keys(paFirst)) if (k.startsWith(s.id + ':') && !list.some(x => s.id + ':' + x.id === k)) delete paFirst[k];
  for (const [uid, l] of per) {
    const w = who.get(uid), p = byId(w.profile); if (!p) continue;
    l.sort((a, b) => paFirst[s.id + ':' + a.id] - paFirst[s.id + ':' + b.id]);
    for (let i = 0; i < l.length; i++) {
      const x = l[i], k = s.id + ':' + x.id, r = PA.streamRule(p, x, i + 1); if (!r || (streamStopped[k] && now - streamStopped[k] < 60000)) continue;
      streamStopped[k] = now;
      try { await stopStream(s, x, r.why, r.header); audit('GoatMediaStackarr', 'Stopped a stream', `${w.name} (${p.name}): ${r.kind === 'bedtime' ? 'bedtime' : r.kind === 'streams' ? 'more screens than allowed' : 'quality higher than allowed'}, ${x.title}`); }
      catch (e) { audit('GoatMediaStackarr', 'Could not stop a stream', `${w.name}: ${cut(e.message, 160)}`); }
    }
  }
}
async function streamTick() {
  const now = Date.now(), mk = monthKey(now), cfg = streamCfg(), use = db.streamUse || (db.streamUse = {}), month = use[mk] || (use[mk] = {});
  let changed = false;
  for (const s of db.services.filter(isMS)) {
    let list; try { list = await mediaSessions(s); } catch { continue; }
    try { playWatch(s, list); } catch {}
    if (s.type === 'plex' && paCfg().on) await paStreams(s, list).catch(e => console.log('[plexaccess] streams: ' + e.message));
    const alive = new Set();
    for (const x of list) {
      if (!x.id) continue;
      const k = s.id + ':' + x.id, last = streamSeen[k], playing = ['playing', 'buffering'].includes(x.state); alive.add(k); streamSeen[k] = now;
      const u = streamOwner(x.user), key = u ? u.id : '@' + cut(String(x.user || '?').toLowerCase(), 60);
      const e = month[key] || (month[key] = { b: 0, w: 0, n: u ? u.name : cut(x.user || '?', 60) });
      if (last && playing && x.kbps > 0) {
        const bytes = Math.round(x.kbps * 125 * Math.min(now - last, MON_MS * 3) / 1000);
        e.b += bytes; if (x.where === 'wan') e.w += bytes; changed = true;
      }
      // Screen time: counted while it plays; at the day's limit it stops, like bedtime.
      if (u && playing && last) { watchAdd(u.id, Math.min(now - last, MON_MS * 3)); changed = true; }
      if (u && playing && last && u.screen && u.role !== 'admin') { screenAdd(u.id, Math.min(now - last, MON_MS * 3)); screenWarn(u); changed = true;
        if (screenOver(u) && !(streamStopped[k] && now - streamStopped[k] < 60000)) { streamStopped[k] = now;
          try { await stopStream(s, x, screenMsg(u), 'Screen time'); audit('GoatMediaStackarr', 'Stopped a stream', `${u.name}: screen time used up (${s.name})`); } catch {}
          continue; } }
      // Bedtime: this profile's streams stop (once a minute at most), with a message on the screen where the media server can show one.
      if (u && playing && u.role !== 'admin' && BED.isNow(u.bedtime) && !(streamStopped[k] && now - streamStopped[k] < 60000)) {
        streamStopped[k] = now;
        try { await stopStream(s, x, `It is bedtime: nothing plays ${BED.until(u.bedtime)}. Sleep well!`, 'Bedtime'); audit('GoatMediaStackarr', 'Stopped a stream', `${u.name}: bedtime (${s.name})`); } catch {}
        continue;
      }
      const lim = streamLimitOf(u); if (!u || !(lim > 0) || !playing) continue;
      const used = streamUsed(e, cfg), pct = used / (lim * 1e9) * 100, gbs = gbText(used);
      if (pct >= 80 && !(e.warn >= 80)) { e.warn = 80; changed = true; notifyUser(u, 'Streaming: 80% used', `You have streamed ${gbs} of your ${lim} GB for this month.`, 'stream', 'profile').catch(() => {}); }
      if (pct < 100 || (cfg.wanOnly && x.where !== 'wan')) continue;
      if (streamStopped[k] && now - streamStopped[k] < 60000) continue;
      streamStopped[k] = now;
      const why = `You have streamed your ${lim} GB for this month. It starts again on ${new Date(nextMonth()).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}. Ask the server owner if you need more.`;
      try { await stopStream(s, x, why); audit('GoatMediaStackarr', 'Stopped a stream', `${u.name}: monthly streaming limit of ${lim} GB reached (${s.name})`); }
      catch (err) { if (!e.stopErr) { e.stopErr = 1; audit('GoatMediaStackarr', 'Could not stop a stream', `${u.name} is over the streaming limit, but ${s.name} refused: ${cut(err.message, 160)}`); } }
      if (!(e.warn >= 100)) { e.warn = 100; changed = true; notifyUser(u, 'Streaming limit reached', why, 'stream', 'profile').catch(() => {}); feed('@admins', 'stream', 'Streaming limit reached', `${u.name} has streamed ${gbs} of ${lim} GB this month.`, 'users'); notify('streamLimit', 'Streaming limit reached', `${u.name} has streamed ${gbs} of ${lim} GB this month. Their streams are stopped until the 1st.`).catch(() => {}); }
    }
    for (const k of Object.keys(streamSeen)) if (k.startsWith(s.id + ':') && !alive.has(k)) { delete streamSeen[k]; delete streamStopped[k]; }
  }
  // Keep a year of months.
  for (const m of Object.keys(use).sort().slice(0, -12)) { delete use[m]; changed = true; }
  if (changed && now - streamSavedAt > 60000) { streamSavedAt = now; save(); }
}
const streamSummary = u => {
  const cfg = streamCfg(), e = streamOf(u), lim = streamLimitOf(u), months = Object.keys(db.streamUse || {}).sort().slice(-6);
  return { month: monthKey(), bytes: streamUsed(e, cfg), all: e ? e.b : 0, wan: e ? e.w : 0, limitGb: lim, custom: u.streamLimit != null, defaultGb: cfg.defaultGb, wanOnly: cfg.wanOnly, resets: nextMonth(),
    history: months.map(m => ({ month: m, bytes: streamUsed(((db.streamUse || {})[m] || {})[u.id], cfg) })) };
};

// ---------- Tracker seeding goals: a finished movie or show is removed once its tracker's rule is met ----------
// Each private tracker has its own rule (a ratio, a number of days seeding, or either/both). Only torrents in the
// chosen categories (Sonarr's and Radarr's), finished, and already imported by Sonarr or Radarr are touched.
const SEED_MS = Math.max(200, +process.env.SEED_GOALS_MS || 600000);
// Speed limits per category (qBittorrent has only one limit for everything, and one per torrent): a category's
// download and upload limits (KB/s, 0 = none) are a total for all its torrents together. Every minute the total is
// shared out as limits on its torrents: evenly among those moving data right now (a stalled or paused one cannot use
// its part, so it does not take one away from the others), and the same part for the rest, so a torrent that starts
// moving is limited from its first second. Torrents that leave the category, or whose category no longer has a limit,
// get their own limit taken off again (only the ones GoatMediaStackarr limited).
const catLimits = sid => ((db.settings.catLimits || {})[sid]) || {};
// A category's limit can be for some hours only ("from"–"to", "HH:MM" in the server's time zone; past midnight is
// fine, 22:00–07:00) and some days (0 = Sunday … 6). Outside them the category has no limit of its own.
const hm = v => { const m = /^(\d\d?):(\d\d)$/.exec(String(v || '')); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };
function catLimitNow(l, d = new Date()) {
  const days = Array.isArray(l.days) && l.days.length ? l.days : null;
  const f = hm(l.from), t = hm(l.to), now = d.getHours() * 60 + d.getMinutes();
  if (f == null || t == null || f === t) return !days || days.includes(d.getDay());
  if (f < t) return now >= f && now < t && (!days || days.includes(d.getDay()));
  // Past midnight: the part after midnight belongs to the day it started on.
  if (now >= f) return !days || days.includes(d.getDay());
  if (now < t) return !days || days.includes((d.getDay() + 6) % 7);
  return false;
}
const DL_ON = /^(downloading|forcedDL|metaDL|forcedMetaDL)$/, UP_ON = /^(uploading|forcedUP)$/;
// One pass at a time: a pass for a changed limit waits for the one running, so it cannot be undone by older values.
let catLimitChain = Promise.resolve();
function catLimitTick(only) { const run = catLimitChain.then(() => catLimitPass(only)); catLimitChain = run.catch(() => {}); return run; }
async function catLimitPass(only) {
  for (const s of db.services.filter(x => x.type === 'qbittorrent' && (!only || x.id === only))) try {
    const lim = catLimits(s.id), heldAll = db.settings.catLimitHeld || {}, held = new Set(heldAll[s.id] || []);
    if (!Object.keys(lim).length && !held.size) continue;
    const list = await qb(s, '/api/v2/torrents/info'); if (!Array.isArray(list)) continue;
    // The category's limit is shared out: most of it among the torrents moving now, a small part among the ones that
    // are not (so one that starts cannot take more than its bit before the next pass). Before, every torrent got the
    // movers' share, so a category with many seeding torrents went far past its limit whenever several started at once.
    const split = (kb, ts, moving) => {
      const out = new Map(); if (!(kb > 0)) { for (const t of ts) out.set(t.hash, 0); return out; }
      const total = kb * 1024, on = ts.filter(moving), idle = ts.length - on.length;
      const idleEach = idle ? Math.max(1024, Math.floor(total * (on.length ? 0.1 : 1) / idle)) : 0;
      const onEach = on.length ? Math.max(1024, Math.floor((total - (idle ? Math.min(total * 0.1, idleEach * idle) : 0)) / on.length)) : 0;
      for (const t of ts) out.set(t.hash, moving(t) ? onEach : idleEach); return out;
    };
    const want = new Map();   // hash -> { dl, up } in bytes/s (0 = no limit of its own)
    for (const [c, l] of Object.entries(lim)) {
      if (!catLimitNow(l)) continue;
      const ts = list.filter(t => (t.category || '') === c); if (!ts.length) continue;
      const dl = split(+l.dl, ts.filter(t => t.progress < 1), t => DL_ON.test(t.state) || t.dlspeed > 0);
      const up = split(+l.up, ts, t => UP_ON.test(t.state) || t.upspeed > 0);
      for (const t of ts) want.set(t.hash, { dl: dl.get(t.hash) || 0, up: up.get(t.hash) });
    }
    // Ours that no longer need one: no limit of their own again.
    for (const t of list) if (held.has(t.hash) && !want.has(t.hash)) want.set(t.hash, { dl: 0, up: 0 });
    const have = v => (+v > 0 ? +v : 0), near = (a, b) => a === b || (a > 0 && b > 0 && Math.abs(a - b) / b < 0.05);
    const groups = { dl: new Map(), up: new Map() };
    for (const t of list) { const w = want.get(t.hash); if (!w) continue;
      if (!near(have(t.dl_limit), w.dl)) groups.dl.set(w.dl, [...(groups.dl.get(w.dl) || []), t.hash]);
      if (!near(have(t.up_limit), w.up)) groups.up.set(w.up, [...(groups.up.get(w.up) || []), t.hash]); }
    for (const [k, path] of [['dl', '/api/v2/torrents/setDownloadLimit'], ['up', '/api/v2/torrents/setUploadLimit']])
      for (const [v, hs] of groups[k]) await qb(s, path, { hashes: hs.join('|'), limit: String(v) });
    const now = [...want].filter(([, w]) => w.dl || w.up).map(([h]) => h).sort();
    if (JSON.stringify(now) !== JSON.stringify([...held].sort())) { db.settings.catLimitHeld = { ...heldAll, [s.id]: now }; if (!now.length) delete db.settings.catLimitHeld[s.id]; save(); }
  } catch {}
}
// Takes the torrents off Sonarr's, Radarr's and Lidarr's queues (the files stay for the download app to deal with),
// blocklisting the release and searching for another when asked. Returns how many queue items were removed.
async function arrQueueRemove(hashes, { block = false, search = false } = {}) {
  const want = new Set(hashes.map(h => String(h).toLowerCase())); let n = 0;
  await Promise.all(db.services.filter(x => ['sonarr', 'radarr', 'lidarr'].includes(x.type)).map(async sv => { try {
    const v = sv.type === 'lidarr' ? 'v1' : 'v3';
    const q = await ext(sv, `/api/${v}/queue?page=1&pageSize=1000`);
    const recs = ((q && q.records) || []).filter(r => r.downloadId && want.has(String(r.downloadId).toLowerCase()));
    if (!recs.length) return;
    await ext(sv, `/api/${v}/queue/bulk?removeFromClient=false&blocklist=${!!block}&skipRedownload=${!search}`, { method: 'DELETE', body: JSON.stringify({ ids: recs.map(r => r.id) }) });
    n += recs.length;
    // Searching again without a blocklist: the apps only search by themselves after blocklisting, so ask them.
    if (search && !block) {
      const cmd = sv.type === 'sonarr' ? { name: 'EpisodeSearch', episodeIds: [...new Set(recs.map(r => r.episodeId).filter(Boolean))] }
        : sv.type === 'radarr' ? { name: 'MoviesSearch', movieIds: [...new Set(recs.map(r => r.movieId).filter(Boolean))] }
        : { name: 'AlbumSearch', albumIds: [...new Set(recs.map(r => r.albumId).filter(Boolean))] };
      if ((cmd.episodeIds || cmd.movieIds || cmd.albumIds).length) await ext(sv, `/api/${v}/command`, { method: 'POST', body: JSON.stringify(cmd) }).catch(() => {});
    }
  } catch (e) { console.log('[downloads] could not update', sv.name + "'s queue:", e.message); } }));
  return n;
}
const seedCfg = () => ({ on: false, cats: ['tv', 'movies'], xseed: true, alias: {}, files: true, rules: [], other: null, done: false, act: 'remove', pub: { on: false, now: true, ratio: 0, days: 0, how: 'either', act: 'remove' }, ...(db.settings.seedGoals || {}) });
const GOALS = require('./lib/seedgoals');
const SEED = require('./lib/seedbonus'), SEED_PRESETS = SEED.PRESETS, SEEDING_STATE = SEED.SEEDING_STATE;
// Staying active: some trackers delete an account that has not downloaded anything for a while (AvistaZ: 90 days).
// The last download from each tracker is remembered; ten days before, the admins hear (then once a week).
function activityCheck(rows, cfg) {
  const last = db.settings.trkLastDl || (db.settings.trkLastDl = {}), now = Date.now(); let changed = false;
  for (const x of rows) if (x.host && x.added > (last[x.host] || 0)) { last[x.host] = x.added; changed = true; }
  const warned = db.settings.trkActWarn || (db.settings.trkActWarn = {}), out = [];
  for (const r of cfg.rules.filter(r => r.activeDays > 0)) {
    const at = Math.max(0, ...Object.keys(last).filter(h => ownRule(cfg, h) === r).map(h => last[h]));
    if (!at) continue;
    const left = Math.ceil((at + r.activeDays * 864e5 - now) / 864e5);
    out.push({ tracker: r.tracker, last: at, left });
    if (left <= 10 && now - (warned[r.tracker] || 0) > 7 * 864e5) {
      warned[r.tracker] = now; changed = true;
      feed('@admins', 'warn', `Download something from ${r.tracker}`, left > 0 ? `Nothing downloaded from it for ${Math.floor((now - at) / 864e5)} days. It deletes accounts with no download in ${r.activeDays} days: ${left} day${left === 1 ? '' : 's'} left.` : `Nothing downloaded from it for ${Math.floor((now - at) / 864e5)} days; it deletes accounts after ${r.activeDays}.`, 'downloads');
    }
  }
  if (changed) save();
  return out;
}

const trackerHost = u => { try { return new URL(String(u)).hostname.toLowerCase().replace(/^(tracker|announce|t|tr)\d*\./, ''); } catch { return ''; } };
const trkCache = new Map();   // hash -> tracker host (a torrent's tracker does not change)
// The Downloads list: each torrent's tracker (its site, "tracker.example.org" → "example.org"), for filtering by tracker.
// qBittorrent names the working tracker in the list; the rest (paused ones, other apps) are looked up behind, a few at a
// time, and appear on the next refresh.
const trkLooking = new Set();
function withTrackers(s, torrents, urlOf) {
  const miss = [];
  for (const x of torrents) {
    let h = trkCache.get(x.hash);
    if (!h && urlOf) { h = trackerHost(urlOf(x)); if (h) trkCache.set(x.hash, h); }
    x.tracker = h || '';
    if (!h && !trkLooking.has(x.hash)) miss.push(x.hash);
  }
  const some = miss.slice(0, 25);
  if (some.length) {
    some.forEach(h => trkLooking.add(h));
    (async () => { for (const hash of some) { try {
      let u = '';
      if (s.type === 'qbittorrent') u = (((await qb(s, '/api/v2/torrents/trackers?hash=' + hash)) || []).map(t => t.url).find(v => /^(https?|udp):/.test(v))) || '';
      else u = ((((await tclients.clientFor(s).info(hash)) || {}).trackers || [])[0] || {}).url || '';
      const h = trackerHost(u); if (h) trkCache.set(hash, h);
    } catch {} finally { setTimeout(() => trkLooking.delete(hash), 10 * 60e3); } } })();
  }
  return torrents;
}
// Private or public, per tracker site. Learned from the torrents themselves (qBittorrent, ruTorrent and Deluge say
// whether a torrent is private) and from Prowlarr (each indexer says public or private); the torrents win. With
// neither, a tracker with a seeding-goal rule, or one whose rules are known, counts as private. null: not known yet.
const privMap = () => db.trkPriv || (db.trkPriv = { t: {}, p: {} });
function learnPriv(host, v, from = 't') {
  if (!host || typeof v !== 'boolean') return;
  const site = RK.siteOf(host), m = privMap()[from]; if (m[site] !== v) { m[site] = v; privDirty = true; }
}
let privDirty = false, privScanAt = 0;
function privOf(host) {
  if (!host) return null;
  const site = RK.siteOf(host), m = privMap();
  if (typeof m.t[site] === 'boolean') return m.t[site];
  if (typeof m.p[site] === 'boolean') return m.p[site];
  if (ownRule(seedCfg(), host)) return true;
  if (SEED.PRESETS.some(p => RK.siteOf(p.tracker) === site)) return true;
  return null;
}
// Every half hour: Prowlarr's indexers (public or private), and one torrent of each tracker not known yet.
async function privScan(force) {
  if (!force && Date.now() - privScanAt < 30 * 60e3) return; privScanAt = Date.now();
  const pr = db.services.find(x => x.type === 'prowlarr' && x.managed) || db.services.find(x => x.type === 'prowlarr');
  if (pr) { try {
    for (const x of (await ext(pr, '/api/v1/indexer')) || []) {
      if (x.protocol === 'usenet' || !x.privacy) continue;
      for (const u of (x.indexerUrls || [x.baseUrl]).filter(Boolean)) { try { learnPriv(new URL(u).hostname, x.privacy !== 'public', 'p'); } catch {} }
    }
  } catch {} }
  const asked = new Set();
  for (const { s, x } of await allTorrents()) {
    const host = trkCache.get(x.hash) || trackerHost(x.tracker); if (!host) continue;
    const site = RK.siteOf(host);
    if (typeof x.private === 'boolean') { learnPriv(host, x.private); continue; }
    if (typeof privMap().t[site] === 'boolean' || asked.has(site) || s.type !== 'qbittorrent' || asked.size >= 25) continue;
    asked.add(site);
    try { const p = await qb(s, '/api/v2/torrents/properties?hash=' + x.hash); const v = typeof p.is_private === 'boolean' ? p.is_private : typeof p.private === 'boolean' ? p.private : null; if (v !== null) learnPriv(host, v); } catch {}
  }
  if (privDirty) { privDirty = false; save(); }
}
// The rule for a tracker: its own; for any other private tracker (or one not known yet), "any other private tracker";
// for a public one, the public trackers' rule.
const pubRule = cfg => { const u = cfg.pub; if (!u || !u.on) return null;
  return u.now ? { ratio: 0, days: 0, how: 'either', now: true, tracker: 'public', act: u.act } : (u.ratio > 0 || u.days > 0) ? { ratio: u.ratio, days: u.days, how: u.how, tracker: 'public', act: u.act } : null; };
const ownRule = (cfg, host) => GOALS.findRule(cfg.rules, host, cfg.alias, db.trkSites || {});
const ruleFor = (cfg, host) => ownRule(cfg, host)
  || (privOf(host) === false ? pubRule(cfg) : (cfg.other && (cfg.other.ratio > 0 || cfg.other.days > 0) ? { ...cfg.other, tracker: '*' } : null));
const goalMet = GOALS.goalMet, seedNeed = GOALS.need;
// How long it has seeded: the app's own count. The time since it finished is only for apps that do not count it (a
// torrent that was stopped all that time has not seeded).
const seedSecsOf = (x, fin) => x.seeding_time != null ? Math.max(0, +x.seeding_time || 0) : fin ? (Date.now() - fin) / 1000 : 0;
// Every torrent of every torrent app, with its tracker, what it uploaded and downloaded, and whether it has met its
// tracker's seeding rule yet (the rules of Settings → Download rules → Seeding goals; it does not matter whether
// removing by itself is on). A finished one that has not is "at risk": removed now, the tracker can count it as a hit
// and run. One that is also not seeding (paused, stopped, failed) is not getting any closer.
async function ratioItems(only) {
  const cfg = seedCfg(), out = [], STOP = /paused|stopped|error|missing/i;
  for (const s of db.services.filter(x => x.type === 'qbittorrent' && (!only || x.id === only.sid))) { try {
    for (const x of await qb(s, '/api/v2/torrents/info' + (only ? '?hashes=' + only.hashes.join('|') : ''))) {
      let host = trkCache.get(x.hash) || trackerHost(x.tracker);
      if (!host) { try { host = trackerHost(((await qb(s, '/api/v2/torrents/trackers?hash=' + x.hash)) || []).map(t => t.url).find(u => /^(https?|udp):/.test(u))); } catch {} }
      if (host) trkCache.set(x.hash, host);
      const fin = x.completion_on > 0 ? x.completion_on * 1000 : 0;
      out.push({ sid: s.id, app: s.name, hash: x.hash, name: x.name, cat: x.category || '', host: host || '', done: x.progress >= 1, state: String(x.state || ''),
        up: +x.uploaded || 0, down: +x.downloaded || 0, ratio: +x.ratio || 0, seedSecs: seedSecsOf(x, fin), size: +x.size || 0 });
    }
  } catch {} }
  for (const s of db.services.filter(x => tclients.TYPES.includes(x.type) && (!only || x.id === only.sid))) { try {
    const c = tclients.clientFor(s);
    for (const x of (await c.list()).torrents) {
      if (only && !only.hashes.includes(x.hash)) continue;
      let host = trkCache.get(x.hash);
      if (!host) { try { const i = await c.info(x.hash); host = trackerHost(((i.trackers || [])[0] || {}).url); } catch {} }
      if (host) trkCache.set(x.hash, host);
      const h = db.history.find(y => y.hash === x.hash), got = (+x.size || 0) * (+x.progress || 0);
      out.push({ sid: s.id, app: s.name, hash: x.hash, name: x.name, cat: x.category || '', host: host || '', done: x.progress >= 1, state: String(x.state || ''),
        up: Math.round((+x.ratio || 0) * got), down: Math.round(got), ratio: +x.ratio || 0, seedSecs: h ? (Date.now() - h.at) / 1000 : 0, size: +x.size || 0 });
    }
  } catch {} }
  return out.map(x => { const r = x.done && x.host ? ruleFor(cfg, x.host) : null, met = !r || goalMet(r, x);
    return { ...x, rule: r ? { ratio: r.ratio || 0, days: r.days || 0, how: r.how || 'either' } : null, risk: !met, need: met ? '' : seedNeed(r, x), stopped: !met && STOP.test(x.state) }; });
}
// Every finished torrent of every torrent app, with its tracker, ratio and seeding time. scope: in a chosen category, or a
// copy cross-seed added (those have a category of their own). `all` has the unfinished ones too, for shared files.
async function seedItems(cfg) {
  const rows = [], all = [], down = [], cats = cfg.cats.map(c => c.toLowerCase());
  const put = x => { x.scope = cats.includes(String(x.cat || '').toLowerCase()) || (cfg.xseed && GOALS.isCross(x)); rows.push(x); all.push(x); };
  const filesAt = (dir, name) => dir ? String(dir).replace(/\/+$/, '') + '/' + name : '';
  for (const s of db.services.filter(x => x.type === 'qbittorrent')) { try {
    const l = await qb(s, '/api/v2/torrents/info'); if (!Array.isArray(l)) throw new Error('no list');
    for (const x of l) {
      const files = String(x.content_path || '').replace(/\/+$/, '') || filesAt(x.save_path, x.name);
      if (!(x.progress >= 1)) { all.push({ sid: s.id, hash: x.hash, files }); continue; }
      let host = trkCache.get(x.hash) || trackerHost(x.tracker);
      if (host && typeof x.private === 'boolean') learnPriv(host, x.private);
      if (!host) { try { host = trackerHost(((await qb(s, '/api/v2/torrents/trackers?hash=' + x.hash)) || []).map(t => t.url).find(u => /^(https?|udp):/.test(u))); } catch {} }
      if (host) trkCache.set(x.hash, host);
      const fin = x.completion_on > 0 ? x.completion_on * 1000 : 0;
      put({ sid: s.id, app: s.name, kind: 'qb', hash: x.hash, name: x.name, cat: x.category || '', tags: x.tags || '', files, host: host || '', state: String(x.state || ''), ratio: +x.ratio || 0, seedSecs: seedSecsOf(x, fin), size: +x.size || 0,
        added: (+x.added_on || 0) * 1000, seeds: x.num_complete >= 0 ? +x.num_complete : null, leeches: x.num_incomplete >= 0 ? +x.num_incomplete : null });
    }
  } catch { down.push(s.name); } }
  for (const s of db.services.filter(x => tclients.TYPES.includes(x.type))) { try {
    const c = tclients.clientFor(s);
    for (const x of (await c.list()).torrents) {
      const files = filesAt(x.path, x.name);
      if (!(x.progress >= 1)) { all.push({ sid: s.id, hash: x.hash, files }); continue; }
      let host = trkCache.get(x.hash), seed = null;
      if (!host || s.type !== 'rutorrent') { try { const i = await c.info(x.hash); host = host || trackerHost(((i.trackers || [])[0] || {}).url); seed = +(i.props || {}).seedTime || 0; } catch {} }
      if (host) trkCache.set(x.hash, host);
      const h = db.history.find(y => y.hash === x.hash);
      put({ sid: s.id, app: s.name, kind: 'tc', hash: x.hash, name: x.name, cat: x.category || '', tags: x.tags || '', files, host: host || '', state: String(x.state || ''), ratio: +x.ratio || 0, seedSecs: seed != null && s.type !== 'rutorrent' ? seed : h ? (Date.now() - h.at) / 1000 : 0, size: +x.size || 0,
        added: (+x.added || 0) * 1000, seeds: x.seeds >= 0 ? +x.seeds : null, leeches: x.peers >= 0 ? +x.peers : null });
    }
  } catch { down.push(s.name); } }
  return { rows, all, down };
}
// ---------- Has Sonarr, Radarr or Lidarr imported it? ----------
const ARR3 = () => db.services.filter(x => ['sonarr', 'radarr', 'lidarr'].includes(x.type)), arrV = s => s.type === 'lidarr' ? 'v1' : 'v3';
const arrCatAt = {};
// The categories each app downloads into (from its own download client settings), remembered, so an app that is off holds
// up only its own downloads and not everybody's.
async function arrCats(s) {
  const kept = (db.settings.arrCats || {})[s.id];
  if (Date.now() - (arrCatAt[s.id] || 0) < 3600e3) return kept; 
  const l = await arrGet(s, `/api/${arrV(s)}/downloadclient`).catch(() => null); if (!Array.isArray(l)) return kept;
  arrCatAt[s.id] = Date.now();
  const cats = [...new Set(l.flatMap(c => (c.fields || []).filter(f => /category$/i.test(f.name || '') && typeof f.value === 'string' && f.value).map(f => f.value.toLowerCase())))];
  if (JSON.stringify(cats) !== JSON.stringify(kept || [])) { (db.settings.arrCats = db.settings.arrCats || {})[s.id] = cats; save(); }
  return cats;
}
// What the apps are still working on: hash → why, and the apps that do not answer.
async function stillImporting() {
  const busy = new Map(), off = [];
  await Promise.all(ARR3().map(async s => {
    try {
      const d = await arrGet(s, `/api/${arrV(s)}/queue?page=1&pageSize=1000`);
      for (const r of (d && d.records) || []) if (r.downloadId && r.trackedDownloadState !== 'imported') {
        const msg = ((r.statusMessages || []).flatMap(m => m.messages || [])[0] || r.errorMessage || '');
        busy.set(String(r.downloadId).toLowerCase(), `${s.name} has not imported it yet${msg ? ': ' + cut(msg, 160) : ''}`);
      }
      await arrCats(s);
    } catch { off.push({ name: s.name, cats: (db.settings.arrCats || {})[s.id] || [] }); }
  }));
  return { busy, off };
}
// Gone from the queue is not proof (an app that has just started has an empty one): its history has to say so. One that was
// grabbed and never imported waits; one it never grabbed (added by hand) does not. '' = fine, else why it waits.
const importedOk = new Set();
async function notImported(x) {
  if (importedOk.has(x.hash)) return '';
  for (const s of ARR3()) {
    const cats = (db.settings.arrCats || {})[s.id] || []; if (cats.length && !cats.includes(String(x.cat || '').toLowerCase())) continue;
    let recs; try { const d = await arrGet(s, `/api/${arrV(s)}/history?page=1&pageSize=100&downloadId=${encodeURIComponent(x.hash.toUpperCase())}`); recs = ((d && d.records) || []).filter(r => String(r.downloadId || '').toLowerCase() === x.hash.toLowerCase()); }
    catch { return `${s.name} is not answering, so it is not known whether it was imported`; }
    if (recs.some(r => /import|ignored|failed/i.test(String(r.eventType)))) break;
    if (recs.some(r => /grabbed/i.test(String(r.eventType)))) return `${s.name} grabbed it but has not imported it`;
  }
  if (importedOk.size > 5000) importedOk.clear(); importedOk.add(x.hash); return '';
}
// A tracker address no goal knows ("bgp.technology"): Sonarr's and Radarr's history says which indexer the torrent came
// from, and that indexer (Prowlarr, or the known trackers) which site it is.
const trkAsked = new Map();
async function learnTrackers(rows, cfg) {
  const known = db.trkSites || (db.trkSites = {}), todo = new Map(); let sites = null;
  for (const x of rows) { const site = RK.siteOf(x.host); if (!x.host || known[site] || cfg.alias[site] || x.cross || GOALS.isCross(x) || ownRule(cfg, x.host) || privOf(x.host) === false || Date.now() - (trkAsked.get(site) || 0) < 3600e3) continue;
    if (!todo.has(site)) todo.set(site, []); if (todo.get(site).length < 3) todo.get(site).push(x); }
  for (const [site, l] of [...todo].slice(0, 10)) {
    trkAsked.set(site, Date.now()); let name = '';
    for (const x of l) { for (const s of ARR3()) { try {
      const d = await arrGet(s, `/api/${arrV(s)}/history?page=1&pageSize=50&downloadId=${encodeURIComponent(x.hash.toUpperCase())}`);
      const r = ((d && d.records) || []).find(y => String(y.downloadId || '').toLowerCase() === x.hash.toLowerCase() && y.data && y.data.indexer); if (r) name = String(r.data.indexer);
    } catch {} if (name) break; } if (name) break; }
    name = cut(name.replace(/\s*\((prowlarr|jackett)\)\s*$/i, '').trim(), 80); if (!name) continue;
    if (!sites) { sites = {}; const pr = prowlarrOf(); if (pr) for (const i of (await ext(pr, '/api/v1/indexer').catch(() => [])) || []) sites[String(i.name).toLowerCase()] = (i.indexerUrls || [i.baseUrl]).filter(Boolean).map(u => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } }).filter(Boolean); }
    const own = sites[name.toLowerCase()] || [], pre = SEED.presetFor({ name, sites: own });
    const all = [...new Set([...own, ...(pre && pre.tracker ? [pre.tracker] : [])])]; if (!all.length) continue;
    known[site] = { name, sites: all.slice(0, 10) }; save();
  }
}
// Public trackers: a torrent that has finished downloading is stopped instead of seeding on (Settings → Download rules
// → Stop public torrents when done). Public or private comes from the torrent itself (qBittorrent's "private" flag); on
// an older qBittorrent that does not say, a tracker with a seeding-goal rule counts as private. When it cannot be told,
// the torrent is left alone. A torrent stopped once is not stopped again, so starting it by hand keeps it seeding, and
// the tag "keep-seeding" keeps a torrent out of this.
const PUBSTOP_DEF = { on: false, cats: [], action: 'stop' };
const pubStopCfg = () => ({ ...PUBSTOP_DEF, ...(db.settings.pubStop || {}) });
const privCache = new Map();
async function qbPrivate(s, x) {
  if (typeof x.private === 'boolean') return x.private;
  if (typeof x.is_private === 'boolean') return x.is_private;
  if (privCache.has(x.hash)) return privCache.get(x.hash);
  let v = null;
  try { const p = await qb(s, '/api/v2/torrents/properties?hash=' + x.hash); if (typeof p.is_private === 'boolean') v = p.is_private; else if (typeof p.private === 'boolean') v = p.private; } catch {}
  if (v === null) {
    let host = trkCache.get(x.hash) || trackerHost(x.tracker);
    if (!host) { try { host = trackerHost(((await qb(s, '/api/v2/torrents/trackers?hash=' + x.hash)) || []).map(t => t.url).find(u => /^(https?|udp):/.test(u))); } catch {} }
    if (host) { trkCache.set(x.hash, host); if (ownRule(seedCfg(), host)) v = true; }
  }
  if (v !== null) { if (privCache.size > 5000) privCache.delete(privCache.keys().next().value); privCache.set(x.hash, v); }
  return v;
}
// ---------- Download rules: shared helpers over every torrent app (qBittorrent, ruTorrent, Deluge) ----------
async function allTorrents() {
  const out = [];
  for (const s of db.services.filter(x => x.type === 'qbittorrent' || tclients.TYPES.includes(x.type))) { try {
    const l = s.type === 'qbittorrent' ? await qb(s, '/api/v2/torrents/info') : (await tclients.clientFor(s).list()).torrents;
    for (const x of l || []) out.push({ s, x });
  } catch (e) { console.log('[downloads] could not list', s.name + ':', e.message); } }
  return out;
}
async function torrentsDo(s, action, hashes, o = {}) {
  if (!hashes.length) return;
  delete qbListCache[s.id];
  if (s.type !== 'qbittorrent') return tclients.clientFor(s).act(action, hashes, o);
  const h = hashes.join('|');
  if (action === 'delete') return qb(s, '/api/v2/torrents/delete', { hashes: h, deleteFiles: o.files ? 'true' : 'false' });
  const n = action === 'pause' ? ['stop', 'pause'] : ['start', 'resume'];
  try { await qb(s, '/api/v2/torrents/' + n[0], { hashes: h }); } catch (e) { if (!e.nf) throw e; await qb(s, '/api/v2/torrents/' + n[1], { hashes: h }); }
}
// The torrents Sonarr, Radarr and Lidarr are waiting for (their download ids), kept for a minute.
let arrQ = { at: 0, set: new Set() };
async function arrQueueHashes() {
  if (Date.now() - arrQ.at < 60000) return arrQ.set;
  const set = new Set();
  await Promise.all(db.services.filter(x => ['sonarr', 'radarr', 'lidarr'].includes(x.type)).map(async sv => { try {
    const q = await ext(sv, `/api/${sv.type === 'lidarr' ? 'v1' : 'v3'}/queue?page=1&pageSize=1000`);
    for (const r of (q && q.records) || []) if (r.downloadId) set.add(String(r.downloadId).toLowerCase());
  } catch {} }));
  arrQ = { at: Date.now(), set }; return set;
}
const ruleLog = (key, x) => { db[key] = [x, ...(db[key] || [])].slice(0, 100); };

// ---------- Seeding rules (Settings → Download rules): for a qBittorrent category (or every torrent), a finished
// torrent is stopped, removed (files kept) or deleted with its files (into the recycle bin when it is on) once its
// ratio is reached and/or it has seeded for so many days. A torrent tagged keep-seeding is left alone; one stopped by
// a rule and started again by hand is not stopped again.
const SEED_ACTIONS = ['stop', 'remove', 'delete'];
function seedRuleClean(x) {
  return { id: /^[a-z0-9]{6,20}$/.test(x.id || '') ? x.id : crypto.randomBytes(5).toString('hex'), sid: String(x.sid || ''), category: cut(x.category === '' ? '' : x.category || '*', 100),
    ratio: Math.min(1000, Math.max(0, Math.round((+x.ratio || 0) * 100) / 100)), days: Math.min(3650, Math.max(0, Math.round((+x.days || 0) * 10) / 10)),
    mode: x.mode === 'all' ? 'all' : 'any', action: SEED_ACTIONS.includes(x.action) ? x.action : 'stop' };
}
// The rule a torrent falls under: its own category's rule first, then "All torrents".
const seedRuleFor = (rules, cat) => rules.find(r => r.category === cat) || rules.find(r => r.category === '*');
const seedMet = (r, x) => {
  const hr = r.ratio > 0 && (+x.ratio || 0) >= r.ratio, hd = r.days > 0 && (+x.seeding_time || 0) >= r.days * 86400;
  if (!(r.ratio > 0) && !(r.days > 0)) return false;
  return r.mode === 'all' ? (!(r.ratio > 0) || hr) && (!(r.days > 0) || hd) : hr || hd;
};
// Public trackers used to have a step inside the seeding goals too. Now *Stop or remove public torrents when done*
// does it ("as soon as it has finished"), or, for one that had to reach a ratio or days first, a seeding rule per
// category. Moved over once.
function seedPubMigrate() {
  const g = db.settings.seedGoals; if (!g || !g.pub || !g.pub.on) return;
  const u = g.pub, cats = (g.cats || []).filter(Boolean);
  if (u.now !== false || !(u.ratio > 0 || u.days > 0)) {
    if (!pubStopCfg().on) db.settings.pubStop = { on: true, cats, action: u.act === 'stop' ? 'stop' : 'remove' };
  } else {
    const sv = db.services.find(x => x.type === 'qbittorrent');
    if (sv) for (const c of cats.length ? cats : ['*']) if (!(db.seedRules || []).some(r => r.sid === sv.id && r.category === c))
      (db.seedRules = db.seedRules || []).push(seedRuleClean({ sid: sv.id, category: c, ratio: u.ratio, days: u.days, mode: u.how === 'both' ? 'all' : 'any', action: u.act === 'stop' ? 'stop' : 'remove' }));
  }
  g.pub = { ...u, on: false }; save(); audit('system', 'Moved the public trackers setting', u.now !== false ? 'to Stop or remove public torrents when done' : 'to seeding rules');
}
setTimeout(() => { try { seedPubMigrate(); } catch (e) { console.log('[seeding] could not move the public trackers setting:', e.message); } }, 5000).unref();
async function seedRulesMigrate() {
  if (db.settings.seedRulesV2) return;
  // The older rules set qBittorrent's own share limits on each torrent: those are put back to qBittorrent's defaults.
  for (const sv of db.services.filter(x => x.type === 'qbittorrent')) {
    const old = (db.seedRules || []).filter(r => r.sid === sv.id && !r.action); if (!old.length) continue;
    try { const l = await qb(sv, '/api/v2/torrents/info'); const hs = (l || []).filter(x => old.some(r => r.category === '*' || r.category === (x.category || ''))).map(x => x.hash);
      for (let i = 0; i < hs.length; i += 200) await qb(sv, '/api/v2/torrents/setShareLimits', { hashes: hs.slice(i, i + 200).join('|'), ratioLimit: -2, seedingTimeLimit: -2, inactiveSeedingTimeLimit: -2 }); } catch { return; }
  }
  db.seedRules = (db.seedRules || []).map(r => r.action ? r : seedRuleClean({ ...r, days: r.minutes ? r.minutes / 1440 : 0 }));
  db.settings.seedRulesV2 = Date.now(); save();
}
async function seedRulesRun() {
  await seedRulesMigrate();
  const rules = db.seedRules || [], done = db.seedDone || (db.seedDone = {}), acted = [], have = new Set();
  for (const sv of db.services.filter(x => x.type === 'qbittorrent')) {
    const mine = rules.filter(r => r.sid === sv.id); if (!mine.length) continue;
    let list; try { list = await qb(sv, '/api/v2/torrents/info'); } catch { continue; }
    const by = { stop: [], remove: [], delete: [] };
    for (const x of list || []) {
      have.add(x.hash);
      if (!(x.progress >= 1) || done[x.hash]) continue;
      if (String(x.tags || '').split(',').map(t => t.trim().toLowerCase()).includes('keep-seeding')) continue;
      const r = seedRuleFor(mine, String(x.category || '')); if (!r || !seedMet(r, x)) continue;
      // A private tracker with a seeding goal: the category's rule waits until that goal is met too, so the tracker never
      // counts it as a hit and run. Then the category's rule decides, even over the tracker's bonus slots.
      const g = (db.settings.seedGoals || {}).rules && (db.settings.seedGoals.rules || []).length ? ruleFor(seedCfg(), trackerHost(x.tracker)) : null;
      if (g && g.tracker !== 'public' && !g.now && !goalMet(g, { ratio: +x.ratio || 0, seedSecs: +x.seeding_time || 0 })) continue;
      by[r.action].push({ x, r });
    }
    // Files another torrent still uses (a cross-seed copy, say) stay: that one is only removed, not deleted.
    const goingDel = new Set(by.delete.map(y => y.x.hash)), cp = t => String(t.content_path || path.join(t.save_path || '', t.name || '')).replace(/\/+$/, '');
    const inside2 = (a, b) => a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
    by.delete = by.delete.filter(y => { const shared = (list || []).some(t => t.hash !== y.x.hash && !goingDel.has(t.hash) && cp(t) && inside2(cp(t), cp(y.x))); if (shared) { y.shared = true; by.remove.push(y); } return !shared; });
    for (const act of SEED_ACTIONS) {
      const l = by[act]; if (!l.length) continue;
      const hs = l.map(y => y.x.hash);
      try {
        if (act === 'stop') await torrentsDo(sv, 'pause', hs);
        else if (act === 'remove') await torrentsDo(sv, 'delete', hs, { files: false });
        else await qbBinDelete(sv, hs, 'Seeding rules');
      } catch (e) { console.log('[downloads] seeding rules could not', act, 'in', sv.name + ':', e.message); continue; }
      for (const { x, r } of l) {
        const why = [r.ratio > 0 && `ratio ${(+x.ratio || 0).toFixed(2)} of ${r.ratio}`, r.days > 0 && `${Math.floor((+x.seeding_time || 0) / 86400)} of ${r.days} days`].filter(Boolean).join(r.mode === 'all' ? ' and ' : ', ');
        done[x.hash] = Date.now(); acted.push({ at: Date.now(), name: cut(x.name, 200), action: act, category: x.category || '', why: why + (l.find(y => y.x === x).shared ? ' (files kept: another torrent uses them)' : '') });
        audit('system', act === 'stop' ? 'Stopped a torrent (seeding rule)' : act === 'remove' ? 'Removed a torrent (seeding rule)' : 'Deleted a torrent and its files (seeding rule)', `${cut(x.name, 120)}: ${why}`);
      }
    }
  }
  // A torrent no longer in qBittorrent is forgotten.
  if (have.size) for (const h of Object.keys(done)) if (!have.has(h)) delete done[h];
  if (acted.length) {
    db.seedRuleLog = [...acted, ...(db.seedRuleLog || [])].slice(0, 100);
    feed('@admins', 'info', 'Seeding rules', acted.length === 1 ? `${acted[0].name}: ${acted[0].action === 'stop' ? 'stopped' : acted[0].action === 'remove' ? 'removed' : 'deleted with its files'} (${acted[0].why})` : `${acted.length} torrents reached their seeding rule`, 'downloads');
  }
  save(); return acted;
}

async function pubStop() {
  const cfg = pubStopCfg(); if (!cfg.on) return [];
  const cats = (cfg.cats || []).map(c => String(c).toLowerCase()), done = new Set(db.pubStopped || []), stopped = [], by = new Map(), remove = cfg.action === 'remove';
  for (const { s, x } of await allTorrents()) {
    if (!(x.progress >= 1) || !/^(uploading|stalledUP|queuedUP)$/.test(x.state || '') || done.has(x.hash)) continue;
    if (cats.length && !cats.includes(String(x.category || '').toLowerCase())) continue;
    if (String(x.tags || '').split(',').map(t => t.trim().toLowerCase()).includes('keep-seeding')) continue;
    // qBittorrent says, or is asked; ruTorrent and Deluge say in their list. Not known: left alone.
    const priv = s.type === 'qbittorrent' ? await qbPrivate(s, x) : (typeof x.private === 'boolean' ? x.private : null);
    if (priv !== false) continue;
    // Removing: only once Sonarr, Radarr or Lidarr have imported it, or they would lose track of the download.
    if (remove && (await arrQueueHashes()).has(String(x.hash).toLowerCase())) continue;
    if (!by.has(s)) by.set(s, []); by.get(s).push(x.hash); stopped.push({ at: Date.now(), name: x.name, app: s.name, size: +x.size || 0, action: remove ? 'remove' : 'stop' });
  }
  for (const [s, hs] of by) { try { await torrentsDo(s, remove ? 'delete' : 'pause', hs, { files: false }); hs.forEach(h => done.add(h)); } catch (e) { console.log('[downloads] could not', remove ? 'remove' : 'stop', 'public torrents in', s.name + ':', e.message); } }
  if (stopped.length) {
    db.pubStopped = [...done].slice(-3000); db.pubLog = [...stopped, ...(db.pubLog || [])].slice(0, 100); save();
    for (const x of stopped) audit('system', x.action === 'remove' ? 'Removed a finished public torrent (files kept)' : 'Stopped a finished public torrent', x.name);
    const w = remove ? 'removed (files kept)' : 'stopped';
    feed('@admins', 'info', remove ? 'Finished public torrents removed' : 'Finished public torrents stopped', stopped.length === 1 ? `${stopped[0].name} finished downloading and was ${w} (public tracker)` : `${stopped.length} finished torrents on public trackers were ${w}`, 'downloads');
  }
  return stopped;
}

// ---------- Stuck downloads: a torrent that has not moved for hours (no seeds, or stuck fetching its details) is removed,
// its release blocklisted and Sonarr/Radarr asked to search for another. Settings → Download rules → Stuck downloads.
const STUCK_DEF = { on: false, hours: 6, meta: true, stalled: true, onlyArr: true, block: true, search: true, unreg: true };
// What a tracker says about a torrent it has removed (or never had): "Unregistered torrent", "Torrent not found"…
const UNREG_RE = /unregistered|not registered|torrent not found|infohash not found|torrent (has been )?(deleted|removed|nuked)|trumped|dupe|complete season uploaded|retitled|specifically banned/i;
const stuckCfg = () => ({ ...STUCK_DEF, ...(db.settings.stuck || {}) });
const stuckSeen = new Map(), unregSeen = new Map();
async function stuckCheck() {
  const cfg = stuckCfg(); if (!cfg.on) { stuckSeen.clear(); return []; }
  cfg.unreg = cfg.unreg !== false;
  const now = Date.now(), seen = new Set(), by = new Map(), gone = [], wait = Math.max(1, +cfg.hours || 6) * 3600e3;
  const arr = cfg.onlyArr ? await arrQueueHashes() : null;
  const all = await allTorrents();
  // Removed by the tracker ("unregistered"): nothing will ever come, so it goes at once instead of after hours.
  // qBittorrent only (each torrent's tracker message is asked for, the not-finished ones, up to 60 at a time).
  const unreg = new Map();
  // Each torrent's trackers are asked about every 10 minutes at most (this runs every half minute).
  if (cfg.unreg) for (const { s, x } of all.filter(y => y.s.type === 'qbittorrent' && y.x.progress < 1).slice(0, 60)) { try {
    const ck = s.id + ':' + x.hash, c = unregSeen.get(ck);
    if (c && now - c.t < 600000) { if (c.msg) unreg.set(ck, c.msg); continue; }
    const tr = await qb(s, '/api/v2/torrents/trackers?hash=' + encodeURIComponent(x.hash));
    const msg = (Array.isArray(tr) ? tr : []).filter(t => !/^\*\*/.test(t.url || '')).map(t => String(t.msg || '')).find(t => UNREG_RE.test(t));
    unregSeen.set(ck, { t: now, msg: msg ? cut(msg, 80) : '' }); if (msg) unreg.set(ck, cut(msg, 80));
  } catch {} }
  for (const k of [...unregSeen.keys()]) if (now - unregSeen.get(k).t > 3600e3) unregSeen.delete(k);
  const unregOf = x => unreg.get(all.find(y => y.x === x).s.id + ':' + x.hash) || '';
  const mark = (s, x, why, hours) => { if (arr && !arr.has(String(x.hash).toLowerCase())) return; if (!by.has(s)) by.set(s, []); if (!by.get(s).includes(x.hash)) { by.get(s).push(x.hash); gone.push({ at: now, name: x.name, app: s.name, why, hours }); } };
  for (const { s, x } of all) {
    const k = s.id + ':' + x.hash, st = String(x.state || '');
    const meta = /^(forced)?metaDL$/.test(st), stalled = st === 'stalledDL';
    if (x.progress >= 1) continue;
    if (!((cfg.meta && meta) || (cfg.stalled && stalled))) { if (cfg.unreg && s.type === 'qbittorrent' && unregOf(x)) mark(s, x, 'removed by the tracker: ' + unregOf(x), 0); continue; }
    seen.add(k);
    if (cfg.unreg && unregOf(x)) { mark(s, x, 'removed by the tracker: ' + unregOf(x), 0); continue; }
    const have = (+x.progress || 0) * (+x.size || 0), prev = stuckSeen.get(k);
    // Any progress starts the clock again.
    if (!prev || have > prev.have + 1024) { stuckSeen.set(k, { t: now, have }); continue; }
    if (now - prev.t < wait) continue;
    if (arr && !arr.has(String(x.hash).toLowerCase())) continue;
    if (!by.has(s)) by.set(s, []); by.get(s).push(x.hash);
    gone.push({ at: now, name: x.name, app: s.name, why: meta ? 'stuck fetching its details' : 'no progress', hours: Math.round((now - prev.t) / 3600e3) });
  }
  for (const k of [...stuckSeen.keys()]) if (!seen.has(k)) stuckSeen.delete(k);
  for (const [s, hs] of by) { try {
    await arrQueueRemove(hs, { block: cfg.block, search: cfg.search });
    await torrentsDo(s, 'delete', hs, { files: true });
    hs.forEach(h => stuckSeen.delete(s.id + ':' + h));
  } catch (e) { console.log('[downloads] could not remove stuck downloads in', s.name + ':', e.message); } }
  if (gone.length) {
    gone.forEach(x => ruleLog('stuckLog', x)); save();
    for (const x of gone) audit('system', 'Removed a stuck download', `${x.name} (${x.why}${x.hours ? ` for ${x.hours} h` : ''})`);
    feed('@admins', 'warn', 'Stuck downloads removed', (gone.length === 1 ? `${gone[0].name}: ${gone[0].why} for ${gone[0].hours} hours.` : `${gone.length} downloads had not moved for hours.`) + (cfg.block ? ' The releases were blocklisted' + (cfg.search ? ' and another is being searched for.' : '.') : ''), 'downloads');
  }
  return gone;
}

// ---------- Disk guard: downloads pause when the downloads or media disk is nearly full, and carry on when there is
// room again (5 GB more than the limit, so they do not flick on and off). Settings → Download rules → Disk guard.
const DISK_DEF = { on: false, minGB: 20 };
const diskCfg = () => ({ ...DISK_DEF, ...(db.settings.diskGuard || {}) });
function diskFree() {
  const seen = new Set(), out = [];
  for (const [name, dir] of [['Downloads', process.env.DOWNLOADS_DIR || '/downloads'], ['Media', process.env.MEDIA_DIR || '/media']]) { try {
    const st = fs.statfsSync(dir), key = st.blocks + ':' + st.bsize + ':' + st.bfree;
    if (seen.has(key)) continue; seen.add(key);
    out.push({ name, dir, free: st.bavail * st.bsize, size: st.blocks * st.bsize });
  } catch {} }
  return out;
}
const ACTIVE_DL = /^(downloading|stalledDL|metaDL|forcedDL|forcedMetaDL|queuedDL|checkingDL|allocating)$/;
// Is qBittorrent's speed schedule (alternative speed at set hours) in its hours right now?
async function qbScheduleNow(s) {
  try { const a = await qb(s, '/api/v2/app/preferences'); if (!a || !a.scheduler_enabled) return false;
    const d = new Date(), m = d.getHours() * 60 + d.getMinutes(), f = a.schedule_from_hour * 60 + a.schedule_from_min, t = a.schedule_to_hour * 60 + a.schedule_to_min, wd = d.getDay();
    // scheduler_days: 0 every day, 1 weekdays, 2 weekends, 3 Monday … 9 Sunday.
    const day = { 0: true, 1: wd >= 1 && wd <= 5, 2: wd === 0 || wd === 6 }[a.scheduler_days] ?? ((a.scheduler_days - 2) % 7 === wd);
    return day && (f <= t ? m >= f && m < t : m >= f || m < t);
  } catch { return false; } }
async function diskGuard() {
  const cfg = diskCfg(), st = db.diskPaused || null, min = Math.max(1, +cfg.minGB || 20) * 1e9;
  const disks = diskFree(), low = disks.find(d => d.free < min);
  const resume = async why => {
    for (const [sid, hs] of Object.entries(st.hashes || {})) { const s = db.services.find(x => x.id === sid); if (s) await torrentsDo(s, 'resume', hs).catch(e => console.log('[disk guard] could not resume', s.name + ':', e.message)); }
    for (const sid of st.sab || []) { const s = db.services.find(x => x.id === sid); if (s) await sabGet(s, 'mode=resume').catch(() => {}); }
    db.diskPaused = null; save();
    feed('@admins', 'ok', 'Downloads carry on', why, 'downloads'); audit('system', 'Disk guard resumed downloads', why);
  };
  if (!cfg.on) { if (st) await resume('The disk guard was switched off.'); return { disks, paused: false }; }
  if (low) {
    // Pause every download still going (and any new one), and SABnzbd's queue; only these are started again later.
    const rec = st || { at: Date.now(), hashes: {}, sab: [], disk: low.name };
    let n = 0;
    const by = new Map();
    for (const { s, x } of await allTorrents()) if (x.progress < 1 && ACTIVE_DL.test(x.state || '')) { if (!by.has(s)) by.set(s, []); by.get(s).push(x.hash); }
    for (const [s, hs] of by) { try { await torrentsDo(s, 'pause', hs); rec.hashes[s.id] = [...new Set([...(rec.hashes[s.id] || []), ...hs])]; n += hs.length; } catch (e) { console.log('[disk guard] could not pause', s.name + ':', e.message); } }
    if (!st) for (const s of db.services.filter(isSab)) { try { await sabGet(s, 'mode=pause'); rec.sab.push(s.id); } catch {} }
    if (!st || n) {
      db.diskPaused = rec; save();
      if (!st) {
        const msg = `${low.name} has ${(low.free / 1e9).toFixed(1)} GB free (the limit is ${cfg.minGB} GB). Downloads are paused until there is room again.`;
        feed('@admins', 'bad', 'Disk nearly full: downloads paused', msg, 'downloads'); audit('system', 'Disk guard paused downloads', msg);
      }
    }
  } else if (st && disks.every(d => d.free >= min + 5e9)) await resume('There is room on the disk again.');
  return { disks, paused: !!db.diskPaused };
}

// ---------- Space saver: big video files re-encoded to H.265 at night, one at a time and at the lowest priority, to take
// about half the space. The new file must be checked (as long, the same audio tracks, at least 15% smaller) before it
// takes the old one's place; the old one goes to the recycle bin. Settings → Download rules → Space saver.
const SAVER = require('./lib/spacesaver');
const SAVER_DEF = { on: false, start: 1, end: 7, minGB: 4, quality: 'balanced', hw: 'auto', folders: [], skipSeeding: true, minSave: 15 };
const saverCfg = () => ({ ...SAVER_DEF, ...(db.settings.saver || {}) });
const saverSt = () => (db.saverState = db.saverState && typeof db.saverState === 'object' ? db.saverState : { done: {}, skip: {}, saved: 0, files: 0 });
const MEDIA_ROOT = () => process.env.MEDIA_DIR || '/media';
let saverJob = null, saverForce = false, saverHold = false, saverQueue = { at: 0, list: [] }, saverNight = null;
const saverFolders = () => { try { return fs.readdirSync(MEDIA_ROOT(), { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => e.name).sort(); } catch { return []; } };
// Folders it works in: those ticked, or every folder except music when none are.
const saverDirs = cfg => { const all = saverFolders(), pick = (cfg.folders || []).filter(f => all.includes(f)); return (pick.length ? pick : all.filter(f => !/^(music|audio|audiobooks?|podcasts?)$/i.test(f))).map(f => path.join(MEDIA_ROOT(), f)); };
// A half-made new file left by a run that never finished (the server restarted while encoding): taken away once it is
// over a day old and is not the one being made now.
const saverLeftover = p => { try { if (saverJob && p.startsWith(saverJob.file.slice(0, -path.extname(saverJob.file).length) + '.goat-saver')) return; if (Date.now() - fs.statSync(p).mtimeMs > 86400e3) { fs.unlinkSync(p); console.log('[space saver] cleared an unfinished file:', p); } } catch {} };
function saverCandidates(force) {
  const cfg = saverCfg(), st = saverSt();
  if (!force && Date.now() - saverQueue.at < 6 * 3600e3) return saverQueue.list;
  const min = Math.max(0.1, +cfg.minGB || 4) * 1e9, list = [];
  for (const d of saverDirs(cfg)) for (const f of SAVER.scan(d, min, 20000, saverLeftover)) {
    const done = st.done[f.path], sk = st.skip[f.path];
    if (done && done.after === f.size) continue;
    if (sk && sk.size === f.size) continue;
    list.push(f);
  }
  saverQueue = { at: Date.now(), list: list.sort((a, b) => b.size - a.size) };
  return saverQueue.list;
}
const saverSkip = (f, why) => { const st = saverSt(); st.skip[f.path] = { size: f.size, why, at: Date.now() }; save(); saverQueue.list = saverQueue.list.filter(x => x.path !== f.path); };
// Sonarr or Radarr is told to look at the show or movie again, so it sees the new file (its size, H.265).
async function saverRescan(file) {
  for (const sv of db.services.filter(x => x.type === 'sonarr' || x.type === 'radarr')) { try {
    const list = await ext(sv, sv.type === 'sonarr' ? '/api/v3/series' : '/api/v3/movie');
    const hit = (list || []).find(x => x.path && (file === x.path || file.startsWith(String(x.path).replace(/\/+$/, '') + '/')));
    if (!hit) continue;
    await ext(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify(sv.type === 'sonarr' ? { name: 'RescanSeries', seriesId: hit.id } : { name: 'RescanMovie', movieIds: [hit.id] }) });
    return sv.name;
  } catch {} }
  return null;
}
async function saverRun(f, job) {
  const cfg = saverCfg(), st = saverSt();
  if (job.stop) return;
  let probe; try { probe = SAVER.judge(await SAVER.ffprobe(f.path), f.path); } catch (e) { return saverSkip(f, e.message); }
  if (probe.skip) return saverSkip(f, probe.skip);
  if (cfg.skipSeeding && f.links > 1) return saverSkip(f, 'still shared with a download that is seeding (a hardlink): shrinking it would use more space, not less');
  const ext_ = path.extname(f.path), tmp = f.path.slice(0, -ext_.length) + '.goat-saver' + ext_;
  const hwWant = SAVER.detectHw(cfg.hw);
  Object.assign(job, { dur: probe.info.dur, hw: hwWant });
  if (job.stop) return;
  const encode = hw => new Promise(done => {
    job.hw = hw; job.pct = 0;
    const a = SAVER.args(f.path, tmp, { hw, quality: cfg.quality, tenBit: probe.info.tenBit, vi: probe.info.vi });
    const pr = require('child_process').spawn('nice', ['-n', '19', 'ffmpeg', ...a], { stdio: ['ignore', 'pipe', 'pipe'] });
    job.proc = pr; let err = '';
    pr.stdout.on('data', b => { const t = String(b), m = t.match(/out_time_(?:us|ms)=(\d+)/g), sp = t.match(/speed=\s*([\d.]+x)/);
      if (m) job.pct = Math.min(99.9, (+m[m.length - 1].split('=')[1] / 1e6) / job.dur * 100); if (sp) job.speed = sp[1]; });
    pr.stderr.on('data', b => { err = (err + b).slice(-2000); });
    pr.on('close', code => done({ ok: code === 0 && !job.stop, err: err.trim().split('\n').slice(-2).join(' ') }));
    pr.on('error', e => done({ ok: false, err: e.message }));
  });
  let r = await encode(hwWant);
  // The graphics card would not do it: once more on the processor.
  if (!r.ok && !job.stop && hwWant !== 'cpu') { try { fs.unlinkSync(tmp); } catch {} console.log('[space saver] ' + hwWant + ' failed (' + r.err + '); using the processor'); r = await encode('cpu'); }
  // (The job stays taken until the new file is checked and swapped, so the same file is not started a second time.)
  job.proc = null;
  if (job.stop) { try { fs.unlinkSync(tmp); } catch {} return; }
  if (!r.ok) { try { fs.unlinkSync(tmp); } catch {} return saverSkip(f, 'the encoder stopped: ' + (r.err || 'no reason given').slice(0, 200)); }
  let after, size2;
  try { after = SAVER.judge(await SAVER.ffprobe(tmp), tmp); size2 = fs.statSync(tmp).size; } catch (e) { try { fs.unlinkSync(tmp); } catch {} return saverSkip(f, 'the new file could not be read'); }
  const bad = SAVER.check(probe, after, f.size, size2, cfg.minSave);
  if (bad) { try { fs.unlinkSync(tmp); } catch {} return saverSkip(f, bad); }
  // The original was changed meanwhile (an upgrade came in): this one is thrown away.
  let now; try { now = fs.statSync(f.path); } catch { now = null; }
  if (!now || now.size !== f.size || now.mtimeMs !== f.mtime) { try { fs.unlinkSync(tmp); } catch {} return; }
  // The old file goes to the recycle bin (or aside), then the new one takes its name.
  const name = path.basename(f.path);
  const e = binPut([f.path], { kind: 'files', name: cut('Before Space saver: ' + name, 200), by: 'Space saver', app: 'Space saver', restore: {} });
  const old = f.path + '.goat-old';
  try {
    if (!e) fs.renameSync(f.path, old);
    fs.renameSync(tmp, f.path);
    if (!e) fs.unlinkSync(old);
  } catch (x) {
    if (!fs.existsSync(f.path)) { try { if (e) BIN.restore(e); else fs.renameSync(old, f.path); } catch {} }
    try { fs.unlinkSync(tmp); } catch {}
    return saverSkip(f, 'could not swap the files: ' + x.message);
  }
  const fresh = fs.statSync(f.path);
  st.done[f.path] = { at: Date.now(), before: f.size, after: fresh.size, hw: job.hw, secs: Math.round((Date.now() - job.at) / 1000) };
  st.saved = (st.saved || 0) + (f.size - fresh.size); st.files = (st.files || 0) + 1;
  st.recent = [{ name, at: Date.now(), before: f.size, after: fresh.size }, ...(st.recent || [])].slice(0, 30);
  if (saverNight) { saverNight.files++; saverNight.saved += f.size - fresh.size; }
  save(); saverQueue.list = saverQueue.list.filter(x => x.path !== f.path);
  audit('system', 'Space saver', `${name}: ${(f.size / 1e9).toFixed(1)} GB → ${(fresh.size / 1e9).toFixed(1)} GB`);
  saverRescan(f.path).catch(() => {});
}
// Each pass of the monitor: start the next file when it is night (or "Run now" was pressed); stop when it is not.
async function saverTick() {
  const cfg = saverCfg(), night = SAVER.inWindow(+cfg.start, +cfg.end), go = cfg.on && !saverHold && (saverForce || night);
  // Paused: until the night is over (then the next night runs as usual).
  if (saverHold && !night && !saverForce) saverHold = false;
  if (!go) {
    if (saverJob) { saverJob.stop = true; try { saverJob.proc && saverJob.proc.kill('SIGTERM'); } catch {} }
    if (saverNight && !saverJob) {
      if (saverNight.files) feed('@admins', 'ok', 'Space saver', `${saverNight.files} file${saverNight.files === 1 ? '' : 's'} made smaller, ${(saverNight.saved / 1e9).toFixed(1)} GB saved.`, 'settings/rules');
      saverNight = null;
    }
    return;
  }
  if (saverJob) return;
  saverNight = saverNight || { files: 0, saved: 0 };
  const next = saverCandidates(false)[0];
  if (!next) { saverForce = false; return; }
  // Taken at once (before anything is awaited), so two checks at the same moment cannot both start a file.
  const job = saverJob = { file: next.path, name: path.basename(next.path), size: next.size, dur: 0, pct: 0, speed: '', hw: '', at: Date.now(), proc: null, stop: false };
  saverRun(next, job).catch(e => console.log('[space saver]', e.message)).finally(() => { if (saverJob === job) saverJob = null; });
}
const saverStatus = () => {
  const cfg = saverCfg(), st = saverSt(), q = saverQueue.list;
  return { cfg, folders: saverFolders(), hw: SAVER.detectHw(cfg.hw), running: saverJob ? { name: saverJob.name, size: saverJob.size, pct: Math.round(saverJob.pct * 10) / 10, speed: saverJob.speed, hw: saverJob.hw, at: saverJob.at } : null,
    force: saverForce, hold: saverHold, waiting: q.length, waitingSize: q.reduce((n, x) => n + x.size, 0), saved: st.saved || 0, files: st.files || 0, recent: (st.recent || []).slice(0, 15),
    skipped: Object.entries(st.skip || {}).sort((a, b) => b[1].at - a[1].at).slice(0, 15).map(([p, x]) => ({ name: path.basename(p), why: x.why, at: x.at })), night: SAVER.inWindow(+cfg.start, +cfg.end) };
};

// ---------- Recyclarr: Sonarr's and Radarr's quality settings kept to the TRaSH Guides' recommendations (sizes per
// quality, a quality profile with its custom formats and scores). Downloaded the first time it is switched on, then
// run once a day. Settings → Download rules → Recyclarr.
const RECY_DEF = { on: false, sonarr: 'web-1080p', radarr: 'hd-bluray-web' };
const RECY_PROFILES = {
  sonarr: { 'web-1080p': ['72dae194fc92bf828f32cde7744e51a1'] },
  radarr: { 'hd-bluray-web': ['d1d67249d3890e49bc12e275d989a7e9'], 'uhd-bluray-web': ['64fb5f9858489bdac2af690e27c8f42f'], both: ['d1d67249d3890e49bc12e275d989a7e9', '64fb5f9858489bdac2af690e27c8f42f'] },
};
const recyCfg = () => ({ ...RECY_DEF, ...(db.settings.recyclarr || {}) });
const RECY_DIR = path.join(DATA, 'recyclarr'), RECY_BIN = path.join(RECY_DIR, 'bin', 'recyclarr');
let recyRun = null;
async function recyInstall(force) {
  const vf = path.join(RECY_DIR, 'bin', 'INSTALLED');
  let at = 0; try { at = +fs.readFileSync(vf, 'utf8') || 0; } catch {}
  if (!force && fs.existsSync(RECY_BIN) && Date.now() - at < 7 * 86400e3) return;
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const r = await fetch(`https://github.com/recyclarr/recyclarr/releases/latest/download/recyclarr-linux-${arch}.tar.xz`, { signal: AbortSignal.timeout(300000) }).catch(e => { throw new Error('could not reach GitHub to download Recyclarr (' + e.message + ')'); });
  if (!r.ok) { if (fs.existsSync(RECY_BIN)) return; throw new Error('GitHub answered ' + r.status + ' for the Recyclarr download'); }
  const tmp = path.join(RECY_DIR, '.dl'); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  fs.writeFileSync(path.join(tmp, 'r.tar.xz'), Buffer.from(await r.arrayBuffer()));
  await new Promise((ok, bad) => require('child_process').execFile('tar', ['-xJf', path.join(tmp, 'r.tar.xz'), '-C', tmp], e => e ? bad(new Error('could not unpack Recyclarr: ' + e.message)) : ok()));
  fs.rmSync(path.join(tmp, 'r.tar.xz'));
  if (!fs.existsSync(path.join(tmp, 'recyclarr'))) throw new Error('the Recyclarr download is laid out differently than expected');
  fs.rmSync(path.join(RECY_DIR, 'bin'), { recursive: true, force: true }); fs.renameSync(tmp, path.join(RECY_DIR, 'bin'));
  fs.writeFileSync(vf, String(Date.now()));
}
// The sound-language formats (Preferred audio language) are not GoatMediaStackarr's to reset: Recyclarr leaves their
// scores alone, and the sound setup runs again after each sync (for the cutoff and minimum scores Recyclarr sets).
const RECY_KEEP = (() => { const L = require('./lib/langpref'); return [L.NAMES.orig, L.NAMES.dub, ...L.LANGS.flatMap(l => [L.NAMES.also(l), L.NAMES.without(l)])]; })();
function recyYaml(cfg) {
  const q = v => JSON.stringify(String(v || ''));
  const block = (type, list) => list.length ? `${type}:\n` + list.map(s => {
    const ids = RECY_PROFILES[type][cfg[type]] || Object.values(RECY_PROFILES[type])[0];
    return `  ${('s' + s.id).replace(/[^a-zA-Z0-9_]/g, '_')}:\n    base_url: ${q(String(s.url).replace(/\/+$/, ''))}\n    api_key: ${q(s.apiKey)}\n    delete_old_custom_formats: true\n    quality_definition:\n      type: ${type === 'sonarr' ? 'series' : 'movie'}\n    quality_profiles:\n` +
      ids.map(id => `      - trash_id: ${id}\n        reset_unmatched_scores:\n          enabled: true\n          except:\n${RECY_KEEP.map(n => `            - ${q(n)}\n`).join('')}`).join('');
  }).join('') : '';
  const pick = t => db.services.filter(s => s.type === t && s.url && s.apiKey);
  return '# Written by GoatMediaStackarr (Settings → Download rules → Recyclarr); changes here are replaced.\n' + block('sonarr', pick('sonarr')) + block('radarr', pick('radarr'));
}
function recySync(by) {
  if (recyRun) return recyRun;
  recyRun = (async () => {
    const cfg = recyCfg(), at = Date.now();
    let out = '', ok = false;
    try {
      const yml = recyYaml(cfg);
      if (!/^(sonarr|radarr):/m.test(yml)) throw new Error('There is no Sonarr or Radarr with an API key under Settings → Apps.');
      fs.mkdirSync(path.join(RECY_DIR, 'config'), { recursive: true });
      await recyInstall(false);
      fs.writeFileSync(path.join(RECY_DIR, 'config', 'recyclarr.yml'), yml, { mode: 0o600 });
      if (!db.settings.recyKey) { db.settings.recyKey = require('crypto').randomBytes(24).toString('hex'); save(); }
      const env = { PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin', HOME: RECY_DIR, TZ: process.env.TZ || 'UTC', LANG: 'C.UTF-8', NO_COLOR: '1', RECYCLARR_CONFIG_DIR: path.join(RECY_DIR, 'config'), RECYCLARR_API_KEY: db.settings.recyKey, DOTNET_gcServer: '0' };
      out = await new Promise(res => require('child_process').execFile(RECY_BIN, ['sync'], { env, cwd: RECY_DIR, timeout: 15 * 60000, maxBuffer: 8 * 1024 * 1024 }, (e, so, se) => {
        ok = !e; res(String(so || '') + String(se || '') + (e && !so && !se ? e.message : ''));
      }));
    } catch (e) { out = e.message; }
    db.recyLast = { at, ok, by: by || 'schedule', out: out.replace(/\u001b\[[0-9;]*m/g, '').slice(-6000) }; save();
    if (ok) audioPrefApply().catch(() => {});
    audit(by || 'system', 'Recyclarr sync', ok ? 'done' : 'failed');
    if (!ok) feed('@admins', 'warn', 'Recyclarr could not update the quality settings', out.split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 300), 'settings/rules');
    return db.recyLast;
  })().finally(() => { recyRun = null; });
  return recyRun;
}



// ---------- Request limits: per person, all requests and/or movies and shows apart, over 1, 7 or 30 days.
function limitsOf(u) {
  const l = u.reqLimit; if (!l || u.role === 'admin') return null;
  const since = Date.now() - (l.days || 7) * 864e5, mine = db.requests.filter(r => r.uid === u.id && r.status !== 'declined' && r.at > since);
  const used = { all: mine.length, movie: mine.filter(r => r.mediaType === 'movie').length, tv: mine.filter(r => r.mediaType === 'tv').length };
  const left = k => (l[k] > 0 ? Math.max(0, l[k] - used[k === 'n' ? 'all' : k === 'movies' ? 'movie' : 'tv']) : null);
  const oldest = mine.length ? Math.min(...mine.map(r => r.at)) : 0;
  return { n: l.n || 0, movies: l.movies || 0, tv: l.tv || 0, days: l.days || 7, used, left: { all: left('n'), movie: left('movies'), tv: left('tv') }, next: oldest ? oldest + (l.days || 7) * 864e5 : 0 };
}
/** What stops one more request of [type] ('movie' or 'tv'), or ''. */
function limitText(u, type) {
  const L = limitsOf(u); if (!L) return '';
  const per = `${L.days === 1 ? 'a day' : L.days === 7 ? 'a week' : 'every ' + L.days + ' days'}`;
  if (L.left.all === 0) return `You have used your ${L.n} request${L.n === 1 ? '' : 's'} (${per}). Ask an admin if you need more.`;
  if (type === 'movie' && L.left.movie === 0) return `You have used your ${L.movies} movie request${L.movies === 1 ? '' : 's'} (${per}).`;
  if (type === 'tv' && L.left.tv === 0) return `You have used your ${L.tv} show request${L.tv === 1 ? '' : 's'} (${per}).`;
  return '';
}

// ---------- Guest pass: a profile that ends by itself (made with a guest invite, or given an end date by an admin).
// When it ends: signed out everywhere and it cannot sign in; its Jellyfin account (if one was made) is turned off.
const guestOver = u => !!(u && u.guestUntil && Date.now() > u.guestUntil);
async function guestTick() {
  for (const u of db.users.filter(x => x.guestUntil && !x.guestEnded && Date.now() > x.guestUntil)) {
    u.guestEnded = Date.now();
    for (const [k, v] of [...sessions]) if (v.uid === u.id) sessions.delete(k);
    for (const sv of db.services.filter(isJF)) { try {
      const ju = ((await (await jfGet(sv, '/Users')).json()) || []).find(x => String(x.Name || '').toLowerCase() === u.name.toLowerCase()); if (!ju) continue;
      await jfGet(sv, `/Users/${ju.Id}/Policy`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...(ju.Policy || {}), IsDisabled: true }) });
    } catch {} }
    saveSess(); save(); audit('GoatMediaStackarr', 'A guest pass ended', u.name);
    feed('@admins', 'user', 'Guest pass ended', `${u.name} can no longer sign in${u.plex ? ' (their Plex sharing stays until you remove it in Plex)' : ''}.`, 'set:users');
  }
}

// ---------- Missing episodes: shows with gaps (lib/gaps.js), from Sonarr's list of missing episodes.
async function gapsOf(sv) {
  const miss = await ext(sv, '/api/v3/wanted/missing?page=1&pageSize=2000&monitored=true&includeSeries=true').catch(() => ({ records: [] }));
  const ids = [...new Set((miss.records || []).map(x => x.seriesId))].slice(0, 80), out = [];
  for (const id of ids) {
    const eps = await ext(sv, `/api/v3/episode?seriesId=${id}`).catch(() => []), se = ((miss.records || []).find(x => x.seriesId === id) || {}).series || {};
    const seasons = GAPS.seasons(eps); if (!seasons.length) continue;
    out.push({ sid: sv.id, seriesId: id, title: se.title || '', year: se.year || 0, tmdb: +se.tmdbId || 0, ended: se.status === 'ended', poster: ((se.images || []).find(i => i.coverType === 'poster') || {}).remoteUrl || '', seasons });
  }
  const rank = x => x.seasons.some(y => y.kind === 'gap') ? 0 : x.seasons.some(y => y.kind === 'unfinished') ? 1 : 2;
  return out.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
}
async function gapsTick() {
  const c = (db.settings || {}).gaps || {}; if (!c.auto) return;
  const h = new Date().getHours(); if (h < 1 || h > 5 || (c.last && Date.now() - c.last < 20 * 3600e3)) return;
  c.last = Date.now(); db.settings.gaps = c; save();
  let n = 0;
  for (const sv of db.services.filter(x => x.type === 'sonarr' && x.url && x.apiKey)) {
    const ids = (await gapsOf(sv).catch(() => [])).flatMap(x => x.seasons.filter(y => y.kind !== 'none').flatMap(y => y.missing.map(e => e.id))).slice(0, 60 - n);
    if (ids.length) { await ext(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify({ name: 'EpisodeSearch', episodeIds: ids }) }).catch(() => {}); n += ids.length; }
  }
  if (n) audit('GoatMediaStackarr', 'Searched for missing episodes', `${n} episode${n === 1 ? '' : 's'} with gaps`);
}

// ---------- Leaving soon (lib/leaving.js): space rules with a warning first and a Keep button for everyone.
const leaveCfg = () => ({ on: false, days: 90, unwatchedDays: 0, freePct: 15, warn: 7, movies: true, shows: true, ...((db.settings || {}).leaving || {}) });
// When anyone in the house last watched each title ("movie:<tmdb>" / "tv:<tmdb>"): Tautulli (or Plex) and Jellyfin.
const houseWatched = (lib) => swr('housewatched', 3600e3, 24 * 3600e3, async () => {
  const w = new Map(), put = (k, t) => { if (k && t && t > (w.get(k) || 0)) w.set(k, t); };
  const byName = (title, year, tv, t) => { const x = HIST.matchLib({ title, year: +year || 0, type: tv ? 'tv' : 'movie' }, lib); if (x) put((x.tv ? 'tv:' : 'movie:') + x.tmdb, t); };
  const tt = tautOf();
  if (tt) { const d = await tautCmd(tt, 'get_history', '&length=10000').catch(() => null);
    for (const x of (d && d.data) || []) { const t = (+x.stopped || +x.date) * 1000; x.media_type === 'episode' ? byName(x.grandparent_title, 0, true, t) : byName(x.title, x.year, false, t); } }
  else for (const sv of db.services.filter(x => x.type === 'plex')) { try {
    const h = (((await plexGet(sv, '/status/sessions/history/all?sort=viewedAt:desc&X-Plex-Container-Start=0&X-Plex-Container-Size=10000')).MediaContainer) || {}).Metadata || [];
    for (const x of h) x.type === 'episode' ? byName(x.grandparentTitle, 0, true, (+x.viewedAt) * 1000) : byName(x.title, x.year, false, (+x.viewedAt) * 1000);
  } catch {} }
  for (const sv of db.services.filter(isJF)) { try {
    for (const ju of ((await (await jfGet(sv, '/Users')).json()) || []).slice(0, 30)) {
      const l = ((await (await jfGet(sv, `/Users/${ju.Id}/Items?Filters=IsPlayed&Recursive=true&IncludeItemTypes=Movie,Episode&Fields=ProviderIds&Limit=5000`)).json()).Items || []);
      for (const x of l) { const t = Date.parse((x.UserData || {}).LastPlayedDate || '') || 0; if (x.Type === 'Movie') { const tm = +((x.ProviderIds || {}).Tmdb || 0); tm ? put('movie:' + tm, t) : byName(x.Name, x.ProductionYear, false, t); } else if (x.SeriesName) byName(x.SeriesName, 0, true, t); }
    }
  } catch {} }
  return [...w.entries()];
}).then(e => new Map(e));
const spaceShortNow = pct => Object.values(db.diskHist || {}).some(e => e.pts.length && e.total > 0 && e.pts[e.pts.length - 1][1] / e.total * 100 < pct);
async function leavingTick(force) {
  const r = leaveCfg(); if (!r.on) { if (db.leaving && db.leaving.length) { db.leaving = []; save(); } return; }
  if (!force && db.leavingT && Date.now() - db.leavingT < 6 * 3600e3) return;
  db.leavingT = Date.now();
  const lib = (await libTitles().catch(() => [])).filter(x => x.tmdb > 0).map(x => ({ ...x, key: (x.tv ? 'tv:' : 'movie:') + x.tmdb, ended: x.status === 'ended', added: Date.parse(x.added || '') || 0 }));
  const watched = await houseWatched(lib).catch(() => new Map()), kept = new Set(Object.keys(db.keep || {}));
  const askers = new Map(); for (const q of db.requests.filter(y => !y.episode && y.status === 'approved')) { const k = q.mediaType + ':' + q.mediaId; askers.set(k, [...new Set([...(askers.get(k) || []), q.uid, ...(q.votes || [])])]); }
  const seen = new Map(); for (const u of db.users) seen.set(u.id, await seenSet(u, lib).catch(() => new Set()));
  const cands = LEAVE.candidates(lib, watched, kept, askers, (u, k) => (seen.get(u) || new Set()).has(k), r);
  const st = LEAVE.step(db.leaving || [], cands, r, !(r.freePct > 0) || spaceShortNow(r.freePct));
  db.leaving = st.list;
  for (const e of st.added) {
    for (const u of askers.get(e.key) || []) notifyUser(userOf(u), 'Leaving soon', `${e.title} goes on ${new Date(e.at).toLocaleDateString()} (${e.why}). Press Keep it to keep it.`, 'leaving', `title:${e.tv ? 'tv' : 'movie'}:${e.key.split(':')[1]}`).catch(() => {});
  }
  if (st.added.length) feed('@all', 'info', 'Leaving soon', `${st.added.length} title${st.added.length === 1 ? '' : 's'}: ${st.added.slice(0, 3).map(x => x.title).join(', ')}${st.added.length > 3 ? '…' : ''}. Keep what you still want.`, '');
  for (const e of st.go) {
    const sv = db.services.find(x => x.id === e.sid); if (!sv) continue;
    const ent = e.tv ? 'series' : 'movie'; let be = null;
    try {
      if (binDays()) { const item = await ext(sv, `/api/v3/${ent}/${e.id}`).catch(() => null);
        if (item && item.path && fs.existsSync(item.path)) be = binPut([item.path], { kind: 'title', name: cut(item.title + (item.year ? ` (${item.year})` : ''), 200), by: 'Leaving soon', sid: sv.id, app: sv.name, restore: { item } }); }
      await ext(sv, `/api/v3/${ent}/${e.id}?deleteFiles=${!be}&addImportExclusion=false`, { method: 'DELETE' });
      swrDrop('lib:' + sv.id); swrDrop('libtitles');
      audit('GoatMediaStackarr', 'Removed (leaving soon)', `${e.title}: ${e.why}${be ? ', in the recycle bin' : ''}`);
    } catch (err) { db.leaving.push(e); audit('GoatMediaStackarr', 'Could not remove (leaving soon)', `${e.title}: ${err.message}`); }
  }
  if (st.go.length) feed('@admins', 'info', 'Removed by the space rules', `${st.go.map(x => x.title).slice(0, 5).join(', ')}${st.go.length > 5 ? '…' : ''}`, '');
  save();
}

// ---------- Movie night intro: trailers (YouTube) the app's player shows before a movie, like at the cinema. Of
// titles coming soon in Radarr and of ones in the library this person has not watched; never the movie itself.
const tmdbVideos = (type, id) => swr(`vids:${type}:${id}`, 7 * 864e5, 30 * 864e5, async () => {
  const sk = db.services.find(x => x.type === 'seerr' && x.url && x.apiKey);
  let v = sk ? ((await arrGet(sk, `/api/v1/${type}/${id}`).catch(() => ({}))).relatedVideos || []).map(x => ({ key: (String(x.url || '').match(/[?&]v=([\w-]{11})/) || [])[1] || x.key, site: x.site, type: x.type, name: x.name })) : [];
  if (!v.length && listKeys().tmdb) { const d = await lists.details(type, id).catch(() => null); v = (((d || {}).videos || {}).results || []).map(x => ({ key: x.key, site: x.site, type: x.type, name: x.name })); }
  return v.filter(x => /youtube/i.test(x.site || '') && /^[\w-]{11}$/.test(x.key || '') && /trailer|teaser/i.test(x.type || ''));
});
async function prerollFor(u, exclude, n, exTitle = '') {
  const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const lib = await libTitles().catch(() => []), seen = await seenSet(u, lib).catch(() => new Set()), now = Date.now();
  const soon = lib.filter(x => !x.tv && x.tmdb && !x.have && x.monitored).map(x => ({ x, w: 3 })), notSeen = lib.filter(x => x.tmdb && x.have > 0 && !seen.has((x.tv ? 'tv:' : 'movie:') + x.tmdb)).map(x => ({ x, w: 1 }));
  const pool = [...soon, ...notSeen].filter(({ x }) => String(x.tmdb) !== String(exclude) && (!exTitle || norm(x.title) !== norm(exTitle)) && kidsOk(u, x.cert)).sort(() => Math.random() - 0.5).sort((a, b) => b.w - a.w + (Math.random() - 0.5) * 3);
  const out = [];
  for (const { x } of pool.slice(0, 12)) {
    const v = (await tmdbVideos(x.tv ? 'tv' : 'movie', x.tmdb).catch(() => []))[0]; if (!v) continue;
    out.push({ key: v.key, title: x.title, year: x.year || 0, soon: !x.have, tv: !!x.tv }); if (out.length >= n) break;
  }
  void now; return out;
}

// ---------- Live TV (lib/livetv.js): channel lists (M3U), read for the app and given to Jellyfin as a tuner.
const liveCfg = () => ({ lists: [], ...((db.settings || {}).livetv || {}) });
const liveChannels = () => swr('livetv', 6 * 3600e3, 3 * 864e5, async () => {
  const out = [];
  for (const l of liveCfg().lists) { try {
    const r = await fetch(l.url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'GoatMediaStackarr' } }); if (!r.ok) throw new Error('HTTP ' + r.status);
    for (const c of LIVE.parseM3u(await r.text())) out.push({ ...c, list: l.id });
  } catch (e) { l.error = e.message; } }
  return out;
});
async function liveToJellyfin() {
  const out = [];
  for (const sv of db.services.filter(x => x.type === 'jellyfin' || x.type === 'emby')) {
    let had = []; try { had = (((await (await jfGet(sv, '/System/Configuration/livetv')).json()) || {}).TunerHosts || []).map(t => t.Url); } catch {}
    for (const l of liveCfg().lists) {
      if (had.includes(l.url)) continue;
      try { const r = await jfGet(sv, '/LiveTv/TunerHosts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ Type: 'm3u', Url: l.url, FriendlyName: l.name, ImportFavoritesOnly: false, AllowHWTranscoding: false, AllowStreamSharing: true, TunerCount: 0 }) });
        if (!r.ok) throw new Error('HTTP ' + r.status); out.push(`${sv.name}: ${l.name}`);
        if (l.epg) await jfGet(sv, '/LiveTv/ListingProviders?ValidateListings=false&ValidateLogin=false', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ Type: 'xmltv', Path: l.epg, EnableAllTuners: true }) }).catch(() => {});
      } catch (e) { l.jfError = `${sv.name}: ${e.message}`; }
    }
  }
  return out;
}

// ---------- Wake and sleep the server (lib/power.js).
const powerCfg = () => ({ on: false, from: '00:30', to: '06:30', idle: 30, wake: '07:00', host: '', user: 'root', mac: '', ...((db.settings || {}).power || {}) });
const defaultGateway = () => { try { const l = fs.readFileSync('/proc/net/route', 'utf8').split('\n').slice(1).map(x => x.trim().split(/\s+/)).find(x => x[1] === '00000000'); if (!l) return ''; const h = l[2]; return [3, 2, 1, 0].map(i => parseInt(h.substr(i * 2, 2), 16)).join('.'); } catch { return ''; } };
function powerKey() { const c = (db.settings || {}).power || {}; if (!c.key) { const k = POWER.makeKey(); db.settings.power = { ...c, key: k.priv, pub: k.pub }; save(); } return db.settings.power; }
function sshRun(cmd, timeout = 15000) {
  const c = powerCfg(), host = c.host || defaultGateway(); if (!host) return Promise.reject(new Error('No address for the computer'));
  const kf = path.join(DATA, '.power-key'); fs.writeFileSync(kf, powerKey().key, { mode: 0o600 });
  return new Promise((res, rej) => require('child_process').execFile('ssh', ['-i', kf, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', `UserKnownHostsFile=${path.join(DATA, '.power-known')}`, '-o', 'ConnectTimeout=8', `${c.user || 'root'}@${host}`, cmd],
    { timeout }, (e, out, err) => e ? rej(new Error(String(err || e.message).trim().split('\n').pop().slice(0, 200))) : res(String(out).trim())));
}
// Something going on: streams, downloads moving, a file being made smaller, the app's player, a backup.
async function busyNow() {
  const why = [];
  for (const sv of db.services.filter(x => x.type === 'plex' || isJF(x))) { try { const st = sv.type === 'plex' ? await plexSessions(sv) : await jfSessions(sv); if (st.length) why.push(`${st.length} watching on ${sv.name}`); } catch {} }
  try { const t = (await allTorrents()).filter(({ x }) => (+x.dlspeed || 0) > 100e3 || (+x.upspeed || 0) > 300e3); if (t.length) why.push(`${t.length} torrent${t.length === 1 ? '' : 's'} moving`); } catch {}
  for (const sv of db.services.filter(isSab)) { try { const q = (await sabGet(sv, 'mode=queue&limit=1')).queue || {}; if (+q.kbpersec > 100) why.push('usenet downloading'); } catch {} }
  if ([...playTickets.values()].some(t => t.exp > Date.now() && Date.now() - (t.last || 0) < 10 * 60000)) why.push('playing in the app');
  if (saverJob) why.push('making a file smaller');
  // The maintenance window's jobs (backups, scans, duplicates) need the server awake.
  if (maintCfg().on && maintNow()) why.push('the maintenance window');
  return why;
}
let powerIdleSince = 0;
async function powerTick() {
  const c = powerCfg(); if (!c.on || !POWER.inHours(c.from, c.to)) { powerIdleSince = 0; return; }
  const busy = await busyNow(); if (busy.length) { powerIdleSince = 0; mon.powerBusy = busy; return; }
  if (!powerIdleSince) { powerIdleSince = Date.now(); return; }
  if (Date.now() - powerIdleSince < c.idle * 60000) return;
  powerIdleSince = 0; const wakeAt = c.wake ? POWER.nextAt(c.wake) : 0;
  audit('GoatMediaStackarr', 'Put the server to sleep', `nothing going on for ${c.idle} min${wakeAt ? ', wakes at ' + c.wake : ''}`);
  db.settings.power = { ...db.settings.power, slept: Date.now() }; save();
  await sshRun(POWER.command(wakeAt), 20000).catch(e => { db.settings.power.error = e.message; save(); });
}

// ---------- Daily screen time (lib/screentime.js): minutes a day per profile, counted while something plays.
const screenUse = () => db.screenUse || (db.screenUse = {});
function screenAdd(uidv, ms) {
  if (!uidv || !(ms > 0)) return;
  const k = ST.dayKey(), d = screenUse()[k] || (screenUse()[k] = {}); d[uidv] = (d[uidv] || 0) + ms;
  for (const old of Object.keys(screenUse())) if (old < ST.dayKey(new Date(Date.now() - 14 * DAY))) delete screenUse()[old];
}
// Watch time: minutes a day for every profile (with a limit or not), kept 60 days, for Settings, Limits and the weekly
// summary of the kids' screen time.
const watchUse = () => db.watchUse || (db.watchUse = {});
function watchAdd(uidv, ms) {
  if (!uidv || !(ms > 0)) return;
  const k = ST.dayKey(), d = watchUse()[k] || (watchUse()[k] = {}); d[uidv] = (d[uidv] || 0) + ms;
  const cut0 = ST.dayKey(new Date(Date.now() - 60 * DAY)); for (const old of Object.keys(watchUse())) if (old < cut0) delete watchUse()[old];
}
const watchDays = n => Array.from({ length: n }, (_, i) => ST.dayKey(new Date(Date.now() - (n - 1 - i) * DAY)));
const wHm = ms => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
function kidsWeekText() {
  const days = watchDays(7), kids = db.users.filter(u => u.kids);
  if (!kids.length) return '';
  const lines = kids.map(u => {
    const per = days.map(k => ((watchUse()[k] || {})[u.id]) || 0), tot = per.reduce((a, b) => a + b, 0);
    const top = per.indexOf(Math.max(...per)), dn = new Date(days[top] + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long' });
    return `${u.name}: ${wHm(tot)} this week (${wHm(tot / 7)} a day on average${tot ? `, most on ${dn} with ${wHm(per[top])}` : ''}).`;
  });
  return lines.join('\n');
}
async function kidsWeekSend(force) {
  const c = (db.settings || {}).kidsWeek || {}; if (!force && c.off) return null;
  const text = kidsWeekText(); if (!text) return null;
  await notify('kidsWeek', "The kids' screen time this week", text, null, { summary: text }).catch(() => {});
  return text;
}
const screenOf = u => ST.today(u && u.screen, ((screenUse()[ST.dayKey()] || {})[u && u.id]) || 0);
const screenOver = u => !!(u && u.role !== 'admin' && u.screen && screenOf(u).left === 0);
const screenMsg = u => `Screen time is up for today (${ST.human(screenOf(u).limit)}). See you tomorrow!`;
// Ten minutes before the end: the person hears, once a day.
function screenWarn(u) {
  const t = screenOf(u); if (t.left == null || t.left > 10 || t.left === 0) return;
  const k = ST.dayKey(); if (u.screenWarned === k) return; u.screenWarned = k;
  notifyUser(u, 'Screen time: 10 minutes left', `${t.left} minutes of today's ${ST.human(t.limit)} left.`, 'stream', 'profile').catch(() => {});
}

// ---------- Tracker log-in reminders: some trackers turn off accounts nobody logs in to (TorrentDay 89 days,
// the AvistaZ network 60). The app cannot log in for you, so it reminds you a week before, and again two days before.
const loginList = () => ((db.settings || {}).logins || []);
const loginLeft = x => x.last ? Math.ceil((x.last + x.days * DAY - Date.now()) / DAY) : null;
async function loginTick() {
  const now = new Date(); if (now.getHours() < 9) return;
  let changed = false;
  for (const x of loginList()) {
    const left = loginLeft(x); if (left == null || left > 7) continue;
    const step = left <= 0 ? 'late' : left <= 2 ? 'soon' : 'week'; if (x.told === step + ':' + x.last) continue;
    x.told = step + ':' + x.last; changed = true;
    const t = left > 0 ? `Log in to ${x.name} within ${left} day${left === 1 ? '' : 's'}` : `Log in to ${x.name} now`;
    const b = `${x.name} turns off accounts nobody logs in to for ${x.days} days. Open ${x.url || x.site}, log in, then press "I logged in" in GoatMediaStackarr (Settings, Download rules).`;
    feed('@admins', 'warn', t, b, 'settings/dlrules'); notify('trackerLogin', t, b).catch(() => {});
  }
  if (changed) save();
}

// ---------- Freeleech hunter (lib/freeleech.js): a tracker's site-wide freeleech is noticed from its newest
// releases; then what is still wanted is looked for on that tracker, and the free releases go to Sonarr and Radarr.
const flCfg = () => ({ on: false, minPct: 90, max: 40, ...((db.settings || {}).flhunt || {}) });
const flState = () => db.flState || (db.flState = {});
let flBusy = false;
const prowlarrOf = () => db.services.find(x => x.type === 'prowlarr' && x.managed) || db.services.find(x => x.type === 'prowlarr');
async function flSearch(pr, id, query) {
  const l = await ext(pr, `/api/v1/search?query=${encodeURIComponent(query)}&indexerIds=${id}&type=search&limit=100`);
  return Array.isArray(l) ? l : [];
}
async function flHunt(pr, ix, st) {
  const sonarr = db.services.find(x => x.type === 'sonarr'), radarr = db.services.find(x => x.type === 'radarr'), c = flCfg();
  const eps = sonarr ? ((await ext(sonarr, '/api/v3/wanted/missing?pageSize=200&sortKey=airDateUtc&sortDirection=descending&includeSeries=true&monitored=true').catch(() => ({}))).records || []) : [];
  const mv = radarr ? ((await ext(radarr, '/api/v3/movie').catch(() => [])) || []).filter(m => m.monitored && !m.hasFile && m.isAvailable !== false) : [];
  const qs = FL.queries(eps, mv, c.max); let found = 0, sent = 0, took = 0;
  for (const q of qs) {
    const free = (await flSearch(pr, ix.id, q.query).catch(() => [])).filter(FL.isFree); if (!free.length) continue; found += free.length;
    const arr = q.kind === 'tv' ? sonarr : radarr; if (!arr) continue;
    for (const x of free.slice(0, 8)) {
      try { const r = await ext(arr, '/api/v3/release/push', { method: 'POST', body: JSON.stringify(FL.push(x)) }); sent++;
        if ([].concat(r || []).some(d => d && d.approved)) { took++; audit('GoatMediaStackarr', 'Freeleech: grabbed', `${x.title} (${ix.name})`); } } catch {}
    }
  }
  Object.assign(st, { hunted: Date.now(), searched: qs.length, found, sent, took: (st.took || 0) + took });
  return { searched: qs.length, found, took };
}
async function flTick(force) {
  const c = flCfg(); if ((!c.on && !force) || flBusy) return;
  if (!force && Date.now() - (flTick.at || 0) < 10 * 60e3) return; flTick.at = Date.now();
  const pr = prowlarrOf(); if (!pr) return;
  // Not while the disk guard has downloads paused for lack of space: nothing new would fit.
  if (db.diskPaused && !force) return;
  flBusy = true;
  try {
    const { list } = await rkIndexers(); const now = Date.now(), S = flState(), log = db.flLog || (db.flLog = []);
    for (const ix of list.filter(x => x.raw && x.raw.protocol !== 'usenet' && x.raw.enable !== false)) {
      const st = S[ix.id] || (S[ix.id] = { name: ix.name });
      if (!force && now - (st.checked || 0) < 30 * 60e3) continue;
      const sh = FL.share(await flSearch(pr, ix.id, '').catch(() => []));
      Object.assign(st, { name: ix.name, checked: now, n: sh.n, pct: sh.pct });
      const on = FL.isEvent(sh, c.minPct);
      if (on && !st.on) {
        Object.assign(st, { on: true, since: now, took: 0 });
        log.unshift({ at: now, name: ix.name, what: 'started', pct: sh.pct }); if (log.length > 60) log.length = 60;
        feed('@admins', 'info', `Freeleech on ${ix.name}`, `${sh.pct}% of its newest releases are free. Looking for what you still want there.`, 'settings/dlrules');
        notify('freeleech', `Freeleech on ${ix.name}`, `${sh.pct}% of ${ix.name}'s newest releases are free to download. GoatMediaStackarr is looking there for everything still wanted.`).catch(() => {});
      } else if (!on && st.on && sh.n >= 15) {
        st.on = false; log.unshift({ at: now, name: ix.name, what: 'ended', took: st.took || 0 });
      }
      // During an event: a hunt at the start, and again every six hours.
      if (st.on && (c.on || force) && now - (st.hunted || 0) > 6 * 3600e3) {
        const h = await flHunt(pr, ix, st).catch(() => null);
        if (h && h.took) feed('@admins', 'download', `Freeleech on ${ix.name}`, `${h.took} free release${h.took === 1 ? '' : 's'} taken by Sonarr and Radarr (from ${h.searched} searches).`, 'downloads');
      }
    }
    save();
  } finally { flBusy = false; }
}

// ---------- Streaming services (TMDB's "where to watch", by country): shown on title pages, and asked about before
// downloading a title that is already on a service the house pays for.
const strCfg = () => ({ region: 'IN', mine: [], ask: true, ...((db.settings || {}).streaming || {}) });
const tmdbImg = p => p ? 'https://image.tmdb.org/t/p/w92' + p : '';
const streamingOf = (type, id) => swr(`wp:${type}:${id}:${strCfg().region}`, 864e5, 7 * 864e5, async () => {
  const region = strCfg().region, sk = db.services.find(x => x.type === 'seerr' && x.url && x.apiKey);
  let p = null;
  if (listKeys().tmdb) { const all = await lists.providers(type, id).catch(() => null); if (all) p = all[region] || {}; }
  if (!p && sk) { const d = await arrGet(sk, `/api/v1/${type}/${id}`).catch(() => null);
    const w = ((d || {}).watchProviders || []).find(x => x.iso_3166_1 === region);
    p = w ? { link: w.link, flatrate: (w.flatrate || []).map(f => ({ provider_id: f.id, provider_name: f.name, logo_path: f.logoPath })) } : {}; }
  return { region, link: (p || {}).link || '', services: ((p || {}).flatrate || []).map(f => ({ id: f.provider_id, name: f.provider_name, logo: tmdbImg(f.logo_path) })) };
});
const strProviderList = () => swr(`wpl:${strCfg().region}`, 7 * 864e5, 30 * 864e5, async () => {
  const region = strCfg().region, sk = db.services.find(x => x.type === 'seerr' && x.url && x.apiKey), out = new Map();
  for (const kind of ['movie', 'tv']) {
    let l = [];
    if (listKeys().tmdb) l = ((await lists.providerList(kind, region).catch(() => [])) || []).map(f => ({ id: f.provider_id, name: f.provider_name, logo: tmdbImg(f.logo_path), p: (f.display_priorities || {})[region] ?? f.display_priority ?? 99 }));
    if (!l.length && sk) l = ((await arrGet(sk, `/api/v1/watchproviders/${kind === 'tv' ? 'tv' : 'movies'}?watchRegion=${region}`).catch(() => [])) || []).map(f => ({ id: f.id, name: f.name, logo: tmdbImg(f.logoPath), p: f.displayPriority ?? 99 }));
    for (const f of l) if (!out.has(f.id)) out.set(f.id, f);
  }
  return [...out.values()].sort((a, b) => a.p - b.p || a.name.localeCompare(b.name)).slice(0, 60);
});

// ---------- Electricity (lib/energy.js): busy or idle each minute; time not running in the sleep hours is asleep.
let energyAt = 0;
async function energyTick() {
  const c = ENERGY.clean((db.settings || {}).energy || {}); if (!c.on) { energyAt = 0; return; }
  const now = Date.now(), store = db.energyUse || (db.energyUse = {});
  const last = energyAt || (db.energyLast || 0); energyAt = now; db.energyLast = now;
  if (last && now - last > 3 * 60000) ENERGY.add(store, powerCfg().on ? 'sleep' : 'off', now - last - 60000, new Date(last + 60000));
  const busy = (await busyNow().catch(() => [])).length > 0;
  ENERGY.add(store, busy ? 'busy' : 'idle', Math.min(now - (last || now - 60000), 3 * 60000) || 60000);
  for (const k of Object.keys(store)) if (k < ENERGY.monthKey(new Date(now - 400 * DAY))) delete store[k];
}

// ---------- Monthly report: what was added and watched, space, trackers, bonus points and electricity, on the 1st.
let seedBonusLast = [];
const monthStart = (y, m) => new Date(y, m, 1).getTime();
const freeTotal = () => Object.values(db.diskHist || {}).filter(e => e.pts.length).reduce((a, e) => ({ free: a.free + e.pts[e.pts.length - 1][1], total: a.total + e.total }), { free: 0, total: 0 });
function monthSnap() {
  const k = ENERGY.monthKey(), s = db.monthSnap || (db.monthSnap = {});
  if (!s[k]) { const f = freeTotal(); if (f.total) { s[k] = f; for (const o of Object.keys(s)) if (o < ENERGY.monthKey(new Date(Date.now() - 400 * DAY))) delete s[o]; save(); } }
}
async function buildReport(y, m) {
  const from = monthStart(y, m), to = monthStart(y, m + 1), key = ENERGY.monthKey(new Date(from)), inM = t => t >= from && t < to;
  const name = new Date(from).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), partial = Date.now() < to;
  const v = { key, name, partial, at: Date.now() };
  // Added: from Sonarr's and Radarr's import history.
  const added = { episodes: 0, movies: 0, shows: [], titles: [] };
  for (const sv of db.services.filter(x => x.type === 'sonarr' || x.type === 'radarr')) {
    const l = await ext(sv, `/api/v3/history/since?date=${new Date(from).toISOString()}&eventType=downloadFolderImported&include${sv.type === 'sonarr' ? 'Series' : 'Movie'}=true`).catch(() => []);
    for (const h of (Array.isArray(l) ? l : []).filter(h => inM(Date.parse(h.date)))) {
      if (sv.type === 'sonarr') { added.episodes++; const t = (h.series || {}).title; if (t && !added.shows.includes(t)) added.shows.push(t); }
      else { added.movies++; const t = (h.movie || {}).title; if (t && !added.titles.includes(t)) added.titles.push(t); }
    }
  }
  added.shows = added.shows.slice(0, 8); added.titles = added.titles.slice(0, 8); v.added = added;
  // Watched: from Tautulli (most watched, and by whom).
  const s = tautOf();
  if (s) try {
    const rows = [];
    for (let start = 0; start < 20000; start += 1000) {
      const d = await tautCmd(s, 'get_history', `&after=${new Date(from - DAY).toISOString().slice(0, 10)}&before=${new Date(to).toISOString().slice(0, 10)}&length=1000&start=${start}`);
      const l = (d && d.data) || []; rows.push(...l); if (l.length < 1000) break;
    }
    const w = yearStats(rows.filter(x => inM((+x.date || +x.started || 0) * 1000)));
    v.watch = { hours: Math.round(w.seconds / 3600), plays: w.plays, episodes: w.episodes, movies: w.movies, topShows: w.topShows.slice(0, 3).map(x => x.title), topMovies: w.topMovies.slice(0, 3).map(x => x.title),
      people: (w.people || []).slice(0, 5).map(x => ({ name: x.title, hours: Math.round(x.seconds / 3600) })) };
  } catch (e) { v.watchNote = e.message; }
  else v.watchNote = 'Add Tautulli under Settings, Apps to see what was watched.';
  const reqs = db.requests.filter(r => inM(r.at)); v.requests = { made: reqs.length, ready: reqs.filter(r => r.stage === 'available').length };
  // Space: free at the start of the month and now (or at the end).
  const snap = (db.monthSnap || {})[key], next = (db.monthSnap || {})[ENERGY.monthKey(new Date(to))], end = partial ? freeTotal() : next || null;
  if (snap && end && end.total) v.space = { used: Math.max(0, snap.free - end.free), freed: Math.max(0, end.free - snap.free), free: end.free, total: end.total };
  v.cleared = (db.seedLog || []).filter(x => inM(x.at) && !x.stopped).reduce((a, x) => a + (x.size || 0), 0);
  v.trackers = (((db.settings || {}).ratio || {}).on ? rkRows() : []).filter(r => r.down > 0).map(r => ({ name: r.name, ratio: r.ratio, status: r.status }));
  v.bonus = seedBonusLast.map(b => ({ host: b.host, perDay: b.perDay, seeding: b.seeding, keep: b.keep })).filter(b => b.perDay > 0);
  v.freeleech = (db.flLog || []).filter(x => inM(x.at) && x.what === 'started').map(x => x.name);
  const ec = (db.settings || {}).energy; if (ec && ec.on) v.energy = ENERGY.estimate((db.energyUse || {})[key], ec);
  return v;
}
const gbT = n => n >= 1e12 ? (n / 1e12).toFixed(1) + ' TB' : Math.round(n / 1e9) + ' GB';
function reportText(v) {
  const L = [`${v.name}${v.partial ? ' (so far)' : ''}`];
  L.push(`Added: ${v.added.movies} movie${v.added.movies === 1 ? '' : 's'}, ${v.added.episodes} episode${v.added.episodes === 1 ? '' : 's'}${v.added.shows.length ? ` (${v.added.shows.slice(0, 4).join(', ')})` : ''}.`);
  if (v.watch) { L.push(`Watched: ${v.watch.hours} hours, ${v.watch.plays} plays.${v.watch.topShows.length ? ' Top shows: ' + v.watch.topShows.join(', ') + '.' : ''}${v.watch.topMovies.length ? ' Top movies: ' + v.watch.topMovies.join(', ') + '.' : ''}`);
    if (v.watch.people.length) L.push('Who watched most: ' + v.watch.people.map(p => `${p.name} ${p.hours} h`).join(', ') + '.'); }
  L.push(`Requests: ${v.requests.made} made, ${v.requests.ready} ready.`);
  if (v.space) L.push(`Space: ${gbT(v.space.used)} used${v.space.freed ? `, ${gbT(v.space.freed)} freed` : ''}; ${gbT(v.space.free)} free now.`);
  if (v.cleared) L.push(`Seeding goals cleared ${gbT(v.cleared)}.`);
  if (v.trackers.length) L.push('Trackers: ' + v.trackers.map(t => `${t.name} ${t.ratio != null ? t.ratio.toFixed(2) : '?'}${t.status !== 'good' ? ' (' + t.status + ')' : ''}`).join(', ') + '.');
  if (v.bonus.length) L.push('Bonus points: about ' + v.bonus.map(b => `${b.perDay} a day on ${b.host}`).join(', ') + '.');
  if (v.freeleech.length) L.push('Freeleech events: ' + v.freeleech.join(', ') + '.');
  if (v.energy) L.push(`Electricity: about ${v.energy.kwh} units, ${v.energy.currency}${v.energy.cost}${v.energy.savedCost ? ` (sleep hours saved ${v.energy.currency}${v.energy.savedCost})` : ''}.`);
  return L.join('\n');
}
async function reportTick() {
  monthSnap();
  const now = new Date(); if (now.getDate() !== 1 || now.getHours() < 9) return;
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1), key = ENERGY.monthKey(prev), R = db.monthReports || (db.monthReports = {});   // not db.reports: that is the problem reports
  if (R[key]) return;
  const v = await buildReport(prev.getFullYear(), prev.getMonth()); R[key] = v;
  for (const k of Object.keys(R).sort().slice(0, -12)) delete R[k];
  save();
  const text = reportText(v);
  feed('@admins', 'info', `${v.name} report`, text.split('\n').slice(1, 3).join(' '), 'report');
  notify('monthly', `GoatMediaStackarr: ${v.name}`, text.split('\n').slice(1).join('\n')).catch(() => {});
}

// ---------- Scores: IMDb, Rotten Tomatoes and Metacritic for a title. Through OMDb (a free key, Settings → Lists),
// else from Radarr for movies in the library (it keeps IMDb, Rotten Tomatoes and Metacritic). Kept for days.
const omdbKey = () => String((((db.settings || {}).lists || {}).omdb || {}).key || '');
const OMDB = () => String(process.env.OMDB_URL || 'https://www.omdbapi.com').replace(/\/+$/, '');
function scoresFromOmdb(d) {
  const n = v => { const x = parseFloat(String(v || '').replace(/,/g, '')); return isFinite(x) ? x : 0; }, r = d.Ratings || [];
  const rt = r.find(x => /rotten/i.test(x.Source)), mc = r.find(x => /metacritic/i.test(x.Source));
  return { imdb: n(d.imdbRating), imdbVotes: Math.round(n(d.imdbVotes)), rt: rt ? Math.round(n(rt.Value)) : 0, mc: mc ? Math.round(n(mc.Value)) : Math.round(n(d.Metascore)), via: 'omdb' };
}
async function scoresOf(type, id, imdb) {
  return swr(`scores:${type}:${id}`, 3 * DAY, 14 * DAY, async () => {
    // No IMDb number given: Radarr or Sonarr knows it for what is in the library.
    if (omdbKey() && !/^tt\d{5,10}$/.test(imdb || '')) { const idx = await libIndex().catch(() => null), e = idx && idx[type === 'tv' ? 'tv' : 'movie'].get(+id), s = e && db.services.find(x => x.id === e.sid);
      if (s) imdb = String(((await ext(s, `/api/v3/${type === 'tv' ? 'series' : 'movie'}/${e.id}`).catch(() => null)) || {}).imdbId || ''); }
    if (omdbKey() && /^tt\d{5,10}$/.test(imdb || '')) {
      const r = await fetch(`${OMDB()}/?apikey=${encodeURIComponent(omdbKey())}&i=${imdb}`, { signal: AbortSignal.timeout(12000) });
      const d = await r.json().catch(() => ({}));
      if (r.status === 401 || /invalid api key/i.test(d.Error || '')) throw Object.assign(new Error('OMDb did not accept the key (Settings, Lists)'), { code: 400 });
      if (d.Response !== 'False') return scoresFromOmdb(d);
    }
    if (type === 'movie') {
      const idx = await libIndex().catch(() => null), e = idx && idx.movie.get(+id), s = e && db.services.find(x => x.id === e.sid);
      if (s) { const x = await ext(s, '/api/v3/movie/' + e.id).catch(() => null), rt = (x && x.ratings) || {};
        const v = k => +((rt[k] || {}).value) || 0;
        if (x) return { imdb: v('imdb'), imdbVotes: +((rt.imdb || {}).votes) || 0, rt: Math.round(v('rottenTomatoes')), mc: Math.round(v('metacritic')), via: 'radarr' }; }
    }
    if (DEMO) return { imdb: 6 + (id % 35) / 10, imdbVotes: 1000 + id * 7, rt: 55 + (id % 45), mc: 45 + (id % 50), via: 'demo' };
    return { imdb: 0, rt: 0, mc: 0, via: '' };
  });
}

// ---------- Catch me up: the last episodes someone watched of a show, retold before they carry on.
async function showEpisodes(tmdb) {
  return swr('showeps:' + tmdb, 6 * 3600e3, 3 * DAY, async () => {
    const idx = await libIndex().catch(() => null), e = idx && idx.tv.get(+tmdb), s = e && db.services.find(x => x.id === e.sid);
    if (s) { const l = await ext(s, '/api/v3/episode?seriesId=' + e.id).catch(() => null);
      if (Array.isArray(l) && l.some(x => x.overview)) return l.map(x => ({ season: +x.seasonNumber, number: +x.episodeNumber, title: cut(x.title || '', 200), overview: cut(x.overview || '', 1500), date: String(x.airDate || x.airDateUtc || '').slice(0, 10) })); }
    if (!listKeys().tmdb) return [];
    const d = await lists.details('tv', tmdb).catch(() => null), out = [];
    for (const sn of ((d && d.seasons) || []).map(x => +(x.season_number != null ? x.season_number : x.seasonNumber)).filter(n => n > 0).slice(0, 40)) {
      const x = await lists.season(tmdb, sn).catch(() => null);
      for (const ep of (x && x.episodes) || []) out.push({ season: +ep.season_number, number: +ep.episode_number, title: cut(ep.name || '', 200), overview: cut(ep.overview || '', 1500), date: String(ep.air_date || '') });
    }
    return out;
  });
}
async function catchUp(u, tmdb) {
  const plays = await recentPlays(u, Date.now() - 400 * DAY).catch(() => []);
  // The demo has no viewing history: there you stopped at the third episode three weeks ago.
  const last = CATCH.where(plays, tmdb) || (DEMO ? { season: 1, number: 3, at: Date.now() - 21 * DAY } : null);
  if (!last) return { none: true };
  const eps = await showEpisodes(tmdb).catch(() => []), r = CATCH.recap(eps, last, 3);
  return { last: { season: last.season, number: last.number, title: (eps.find(e => e.season === last.season && e.number === last.number) || {}).title || '' }, at: last.at, ago: CATCH.since(last.at), ...r };
}

// ---------- New seasons: Sonarr learns of one (from TheTVDB), so the people who watched the show hear about it, and
// (when turned on) the season is monitored and looked for, to download as soon as it is out.
// Switch profile: who may be switched to. Never an admin, a profile with two-step sign-in or passkeys (switching
// would get round them), a guest whose pass is over, or someone who must set up two-step sign-in. A kids profile
// without a PIN only from a grown-up's profile (so a kid at their screen-time limit cannot hop to a sibling).
const switchBad = new Map();
function switchable(from, t) {
  if (!t || t.role === 'admin' || guestOver(t) || (t.totp && t.totp.on) || (t.passkeys || []).length || need2fa(t)) return false;
  if (t.pin) return true;
  return !!(t.kids && wsCfg().kidsNoPin && !from.kids);
}
const wsCfg = () => ({ switcher: false, kidsNoPin: false, festivals: true, ...((db.settings || {}).watch || {}) });
const nsCfg = () => ({ on: false, auto: false, ...((db.settings || {}).newSeason || {}) });
async function seasonTick(force) {
  const c = nsCfg(); if (!c.on && !force) return [];
  if (!force && Date.now() - (mon.seasonAt || 0) < 6 * 3600e3) return []; mon.seasonAt = Date.now();
  const known = db.seasonKnown || (db.seasonKnown = {}), found = [];
  for (const s of db.services.filter(x => x.type === 'sonarr' && x.url && x.apiKey)) {
    const l = await ext(s, '/api/v3/series').catch(() => null); if (!Array.isArray(l)) continue;
    for (const x of l) {
      const nums = (x.seasons || []).map(y => +y.seasonNumber).filter(n => n > 0); if (!nums.length) continue;
      const k = s.id + ':' + x.id, mx = Math.max(...nums);
      if (known[k] == null) { known[k] = mx; continue; }   // first look: only remembered
      if (mx > known[k]) { known[k] = mx; found.push({ s, x, season: mx }); }
    }
  }
  save();
  const lib = found.length ? await libTitles().catch(() => []) : [];
  for (const { s, x, season } of found) {
    // A show that is on the "leaving soon" list (about to be deleted for space) is only told about, not downloaded.
    const leaving = (db.leaving || []).some(l => l.key === 'tv:' + (+x.tmdbId || 0)) && !(db.keep || {})['tv:' + (+x.tmdbId || 0)];
    let auto = false;
    if (c.auto && !leaving && !db.diskPaused) { try {
      const ser = await ext(s, '/api/v3/series/' + x.id); for (const y of ser.seasons || []) if (+y.seasonNumber === season) y.monitored = true;
      await ext(s, '/api/v3/series/' + x.id, { method: 'PUT', body: JSON.stringify(ser) });
      await ext(s, '/api/v3/command', { method: 'POST', body: JSON.stringify({ name: 'SeasonSearch', seriesId: x.id, seasonNumber: season }) }); auto = true;
    } catch (e) { console.log('[seasons] ' + x.title + ': ' + e.message); } }
    const tm = +x.tmdbId || 0, who = new Set();
    for (const u of db.users) {
      if (tm && ((db.requests || []).some(r => r.uid === u.id && r.mediaType === 'tv' && +r.mediaId === tm) || (db.watchlist || []).some(w => w.uid === u.id && w.type === 'tv' && +w.id === tm))) { who.add(u); continue; }
      if (tm && (await seenSet(u, lib).catch(() => new Set())).has('tv:' + tm)) who.add(u);
    }
    const body = auto ? `It will be downloaded as soon as it is out${x.nextAiring ? ' (' + String(x.nextAiring).slice(0, 10) + ')' : ''}.` : 'A new season was announced.';
    for (const u of who) notifyUser(u, `Season ${season} of ${x.title}`, body, 'newseason', tm ? `title:tv:${tm}` : '');
    feed('@admins', 'info', `Season ${season} of ${x.title}`, body + (who.size ? ` Told ${who.size} ${who.size === 1 ? 'person' : 'people'} who watched it.` : ''), tm ? `title:tv:${tm}` : '');
    notify('newSeason', `Season ${season} of ${x.title}`, body).catch(() => {});
    audit('system', 'New season found', `${x.title} season ${season}${auto ? ', monitored and searched' : ''}`);
  }
  return found.map(f => ({ title: f.x.title, season: f.season }));
}

// ---------- AniList: anime someone finishes here is marked on their AniList; their "planning" list joins their
// watchlist here. Only shows Sonarr has as anime.
const aniApp = () => String((((db.settings || {}).lists || {}).anilist || {}).id || '');
async function syncAniList(u) {
  const al = u.anilist; if (!al || !al.token) return;
  const c = ANI.create(al.token), o = al.opts || {};
  if (o.send !== false) {
    const since = al.sentAt || Date.now() - 14 * DAY, plays = await recentPlays(u, since), idx = await libIndex().catch(() => null), best = new Map();
    for (const p of plays) if (p.type === 'episode') { const k = p.show + ':' + p.season; if (!best.has(k) || best.get(k).number < p.number) best.set(k, p); }
    for (const p of best.values()) {
      const e = idx && idx.tv.get(+p.show), s = e && db.services.find(x => x.id === e.sid); if (!s) continue;
      const ser = await swr(`stype:${s.id}:${e.id}`, DAY, 7 * DAY, () => ext(s, '/api/v3/series/' + e.id)).catch(() => null);
      if (!ser || ser.seriesType !== 'anime') continue;
      const eps = await showEpisodes(+p.show).catch(() => []), first = eps.find(x => x.season === p.season && x.number === 1);
      const m = ANI.pickSeason(await c.search(ser.title), ser.title, p.season, first && +String(first.date).slice(0, 4)); if (!m) continue;
      const cur = await c.entry(m.id, al.id); if (cur && (cur.progress >= p.number || cur.status === 'COMPLETED')) continue;
      await c.progress(m.id, p.number, m.episodes); al.sent = (al.sent || 0) + 1;
    }
    al.sentAt = Date.now();
  }
  if (o.plan !== false && listKeys().tmdb) {
    const done = new Set(al.done || []), have = new Set((db.watchlist || []).filter(w => w.uid === u.id).map(w => wlKey(w.type, w.id))); let added = 0;
    for (const m of (await c.planning(al.id)).slice(0, 200)) {
      if (done.has(m.id)) continue; done.add(m.id);
      const title = (m.title || {}).english || (m.title || {}).romaji, kind = m.format === 'MOVIE' ? 'movie' : 'tv', year = (m.startDate || {}).year;
      const hit = (await lists.search(kind, title, year).catch(() => []))[0] || (year ? (await lists.search(kind, title).catch(() => []))[0] : null); if (!hit) continue;
      if (!have.has(wlKey(kind, +hit.id))) { await botApi(u, 'POST', '/api/watchlist', { type: kind, id: +hit.id, title: hit.title || hit.name || title, year: String(hit.release_date || hit.first_air_date || '').slice(0, 4) }).catch(() => {}); added++; }
    }
    al.done = [...done].slice(-3000); al.planned = (al.planned || 0) + added;
  }
  al.last = Date.now(); al.error = ''; save();
}

// ---------- On the way to the library (lib/pipeline.js): every title Sonarr and Radarr are busy with, and where it
// is now. Looked at every 15 seconds at most.
async function pipelineAll() {
  return swr('pipeline', 15000, 60000, async () => {
    const items = new Map(), now = Date.now();
    const get = (s, tv, id, o) => {
      const k = s.id + ':' + id; let x = items.get(k);
      if (!x) { x = { key: k, sid: s.id, app: s.name, kind: tv ? 'tv' : 'movie', id: +id, tmdb: 0, title: '', year: 0, poster: '', stage: 'done', eps: {}, size: 0, left: 0, eta: '', problem: '', why: '', at: 0 }; items.set(k, x); }
      if (o && !x.title) { const img = (o.images || []).find(i => i.coverType === 'poster') || {}; x.title = o.title || ''; x.year = +o.year || 0; x.tmdb = +o.tmdbId || 0; x.poster = img.remoteUrl || o.remotePoster || ''; }
      return x;
    };
    const mark = (x, epId, st) => { if (epId) { const cur = x.eps[epId]; if (!cur || PIPE.worse(st.stage, cur.stage) === st.stage) x.eps[epId] = { ...(cur || {}), ...st }; } x.stage = PIPE.worse(x.stage, st.stage); };
    await Promise.all(db.services.filter(s => (s.type === 'sonarr' || s.type === 'radarr') && s.url && s.apiKey).map(async s => {
      const tv = s.type === 'sonarr', inc = tv ? 'includeSeries=true&includeEpisode=true' : 'includeMovie=true';
      const [q, cmds, miss, hist] = await Promise.all([
        ext(s, `/api/v3/queue?page=1&pageSize=200&${inc}`).catch(() => null), ext(s, '/api/v3/command').catch(() => []),
        ext(s, `/api/v3/wanted/missing?page=1&pageSize=60&sortKey=${tv ? 'episodes.airDateUtc' : 'movies.digitalRelease'}&sortDirection=descending&monitored=true${tv ? '&includeSeries=true' : ''}`).catch(() => null),
        ext(s, `/api/v3/history/since?date=${encodeURIComponent(new Date(now - DAY).toISOString())}&${inc}`).catch(() => [])]);
      for (const r of ((q && q.records) || [])) {
        const id = tv ? +r.seriesId : +r.movieId; if (!id) continue;
        const x = get(s, tv, id, tv ? r.series : r.movie), st = PIPE.stageOfRecord(r), ep = r.episode || {};
        mark(x, tv ? +r.episodeId : 0, { s: ep.seasonNumber != null ? +ep.seasonNumber : +r.seasonNumber, e: +ep.episodeNumber || 0, ...st });
        if (st.stage === 'downloading' || st.stage === 'queued') { x.size += +r.size || 0; x.left += +r.sizeleft || 0; if (st.eta && st.eta > x.eta) x.eta = st.eta; }
        if (st.problem && !x.problem) x.problem = st.problem; if (st.why && !x.why) x.why = st.why;
      }
      const look = PIPE.searches(cmds), all = look.some(c => c.all);
      for (const c of look.slice(0, 20)) {
        if (tv && c.seriesId) { const o = await swr(`pipe:ser:${s.id}:${c.seriesId}`, 3600e3, DAY, () => ext(s, '/api/v3/series/' + c.seriesId)).catch(() => null); const x = get(s, true, c.seriesId, o);
          if (!c.episodeIds.length) mark(x, 0, { stage: 'searching' }); }
        for (const eid of c.episodeIds.slice(0, 30)) { const e = await ext(s, '/api/v3/episode/' + eid).catch(() => null); if (!e) continue;
          const o = await swr(`pipe:ser:${s.id}:${e.seriesId}`, 3600e3, DAY, () => ext(s, '/api/v3/series/' + e.seriesId)).catch(() => null);
          mark(get(s, true, e.seriesId, o), eid, { s: +e.seasonNumber, e: +e.episodeNumber, stage: 'searching' }); }
        for (const mid of c.movieIds.slice(0, 30)) { const o = await swr(`pipe:mov:${s.id}:${mid}`, 3600e3, DAY, () => ext(s, '/api/v3/movie/' + mid)).catch(() => null); mark(get(s, false, mid, o), 0, { stage: 'searching' }); }
      }
      for (const r of ((miss && miss.records) || [])) {
        if (tv) { const x = get(s, true, +r.seriesId, r.series); if (x.eps[r.id]) continue; mark(x, +r.id, { s: +r.seasonNumber, e: +r.episodeNumber, stage: all ? 'searching' : 'missing' }); }
        else if (r.isAvailable !== false) { const x = get(s, false, +r.id, r); if (x.stage === 'done') mark(x, 0, { stage: all ? 'searching' : 'missing' }); }
      }
      for (const h of (Array.isArray(hist) ? hist : (hist && hist.records) || [])) {
        if (!/downloadFolderImported|^3$/.test(String(h.eventType))) continue;
        const id = tv ? +h.seriesId : +h.movieId; if (!id) continue;
        const x = get(s, tv, id, tv ? h.series : h.movie), ep = h.episode || {}, at = Date.parse(h.date) || 0;
        if (tv && h.episodeId && !x.eps[h.episodeId]) x.eps[h.episodeId] = { s: +ep.seasonNumber, e: +ep.episodeNumber, stage: 'done' };
        if (at > x.at) x.at = at;
      }
    }));
    const out = [...items.values()].filter(x => x.title).map(x => {
      const eps = Object.values(x.eps), parts = PIPE.STAGES.map(st => { const l = eps.filter(e => e.stage === st); return l.length ? { stage: st, n: l.length, line: PIPE.epLine(l) } : null; }).filter(Boolean);
      return { key: x.key, sid: x.sid, app: x.app, kind: x.kind, id: x.id, tmdb: x.tmdb, title: x.title, year: x.year, poster: x.poster, stage: x.stage,
        progress: x.size > 0 ? Math.round((1 - x.left / x.size) * 1000) / 1000 : 0, eta: x.eta, problem: x.problem, why: x.why, at: x.at, parts,
        eps: Object.fromEntries(Object.entries(x.eps).map(([k, e]) => [k, { stage: e.stage, progress: e.progress || 0, eta: e.eta || '', problem: e.problem || '' }])) };
    }).sort((a, b) => PIPE.STAGES.indexOf(a.stage) - PIPE.STAGES.indexOf(b.stage) || (b.at - a.at) || a.title.localeCompare(b.title));
    return out;
  });
}

// ---------- Ratio keeper (lib/ratiokeeper.js): every tracker's upload and download are counted, its standing worked
// out, and (when chosen) Prowlarr is set per tracker: freeleech only while its ratio is close to the minimum, and a
// lower priority the worse it stands. Torrents of a tracker that needs upload are not removed by the seeding goals.
const RK_MS = Math.max(200, +process.env.RATIO_MS || 300000);
const rkCfg = () => ({ on: false, prowlarr: true, keep: true, trackers: {}, ...(db.settings.ratio || {}) });
const rkCounts = () => db.ratioCounts || (db.ratioCounts = { trk: {}, seen: {} });
/** Each tracker (by site) with its standing, its settings and the Prowlarr indexer it is. */
function rkRows() {
  const cfg = rkCfg(), cnt = rkCounts().trk, sites = new Set([...Object.keys(cnt), ...Object.keys(cfg.trackers)]);
  // Only private trackers (or ones matched to a private Prowlarr indexer while not known yet).
  return [...sites].filter(site => { const v = privOf(site); return v === true || (v === null && !!(cfg.trackers[site] || {}).indexerId); }).sort().map(site => { const c = cfg.trackers[site] || {}, st = RK.standing(cnt[site], c);
    return { site, name: c.name || site, indexerId: c.indexerId || 0, min: st.min, baseUp: +c.baseUp || 0, baseDown: +c.baseDown || 0, baseAt: c.baseAt || 0, counted: cnt[site] || { up: 0, down: 0 }, ...st,
      managed: !!(c.orig && cfg.on && cfg.prowlarr), torrents: Object.values(rkCounts().seen).filter(v => v.s === site).length }; });
}
const rkStatus = site => { const r = rkRows().find(x => x.site === RK.siteOf(site)); return r && r.down > 0 ? r : null; };
// Prowlarr's indexers matched to the trackers' sites (by the addresses they use).
async function rkIndexers() {
  const pr = db.services.find(x => x.type === 'prowlarr' && x.managed) || db.services.find(x => x.type === 'prowlarr'); if (!pr) return { pr: null, list: [] };
  const l = await ext(pr, '/api/v1/indexer').catch(() => []);
  return { pr, list: (Array.isArray(l) ? l : []).filter(x => x.privacy !== 'public').map(x => ({ id: x.id, name: x.name, sites: [...new Set((x.indexerUrls || [x.baseUrl]).filter(Boolean).map(u => { try { return RK.siteOf(new URL(u).hostname); } catch { return ''; } }).filter(Boolean))], raw: x })) };
}
async function ratioTick() {
  const cfg = rkCfg(); if (!cfg.on) return;
  const items = await ratioItems().catch(() => []);
  await privScan().catch(() => {});
  // Private trackers only: public ones keep no ratio.
  RK.accumulate(rkCounts(), items.filter(x => x.host && privOf(x.host) !== false).map(x => ({ hash: x.hash, host: x.host, up: x.up, down: x.down })));
  // Indexers found for trackers not matched yet.
  const { pr, list } = await rkIndexers();
  for (const site of Object.keys(rkCounts().trk)) { const c = cfg.trackers[site] || (cfg.trackers[site] = {}); if (!c.indexerId) { const ix = list.find(x => x.sites.includes(site)); if (ix) { c.indexerId = ix.id; c.name = ix.name; } } }
  // Told when a tracker gets worse.
  for (const r of rkRows()) { const c = cfg.trackers[r.site] || (cfg.trackers[r.site] = {});
    if (c.last && c.last !== r.status && (r.status === 'danger' || (r.status === 'watch' && c.last === 'good')))
      feed('@admins', 'warn', `${r.name}: ratio ${r.ratio != null ? r.ratio.toFixed(2) : '?'}`, `${r.advice}. ${(r.buffer / RK.GB).toFixed(1)} GB left before the minimum ${r.min}.`, 'settings/dlrules');
    c.last = r.status; }
  // Prowlarr: freeleech only in danger, and the priority by standing; what it was is kept, to put back.
  if (pr && cfg.prowlarr) for (const r of rkRows()) { const c = cfg.trackers[r.site]; if (!c || !c.indexerId || r.down <= 0) continue;
    const ix = list.find(x => x.id === c.indexerId); if (!ix) continue;
    const raw = JSON.parse(JSON.stringify(ix.raw)), fl = RK.freeleechField(raw.fields), wantFl = r.status === 'danger', wantP = RK.PRIORITY[r.status];
    if (!c.orig) c.orig = { priority: raw.priority, freeleech: fl ? !!fl.value : null };
    let change = false;
    if (raw.priority !== wantP) { raw.priority = wantP; change = true; }
    if (fl) { const v = wantFl || !!c.orig.freeleech; if (!!fl.value !== v) { fl.value = v; change = true; } }
    if (change) { try { await ext(pr, `/api/v1/indexer/${raw.id}?forceSave=true`, { method: 'PUT', body: JSON.stringify(raw) }); audit('GoatMediaStackarr', 'Ratio keeper set a tracker', `${r.name}: priority ${wantP}${fl ? ', freeleech only ' + (fl.value ? 'on' : 'off') : ''}`); } catch {} }
  }
  db.settings.ratio = cfg; save();
}
// Turned off (or Prowlarr no longer managed): each tracker's priority and freeleech setting go back to what they were.
async function ratioRestore() {
  const cfg = rkCfg(), { pr, list } = await rkIndexers(); if (!pr) return;
  for (const c of Object.values(cfg.trackers)) { if (!c.orig || !c.indexerId) continue;
    const ix = list.find(x => x.id === c.indexerId); if (ix) { const raw = JSON.parse(JSON.stringify(ix.raw)), fl = RK.freeleechField(raw.fields);
      raw.priority = c.orig.priority ?? raw.priority; if (fl && c.orig.freeleech != null) fl.value = c.orig.freeleech;
      try { await ext(pr, `/api/v1/indexer/${raw.id}?forceSave=true`, { method: 'PUT', body: JSON.stringify(raw) }); } catch {} }
    delete c.orig; }
  db.settings.ratio = cfg; save();
}

// One look at everything (dry: only say what would happen). Each torrent gets one fate and its reason (lib/seedgoals.js).
// Automatic (cfg.on): what is due goes by itself. Manual: only what is clicked goes. pick: 'due' (all that are due), or a
// set of sid + hash: those, also ones kept for bonus, few seeders or the ratio keeper, but never one whose goal is not met
// or that is not imported.
async function seedCheck(dry, pick = null) {
  await privScan().catch(() => {});
  const cfg = seedCfg(), { rows: every, all, down } = await seedItems(cfg), { busy, off } = await stillImporting(), now = Date.now();
  await learnTrackers(every, cfg).catch(() => {});
  const rk = rkCfg(), history = new Map();
  const ctx = {
    ruleOf: h => ruleFor(cfg, h), done: cfg.done,
    // Stopped or removed by a seeding rule (its category's): not started again for a bonus slot.
    ruled: x => !!(db.seedDone || {})[x.hash],
    // Public trackers have their own choice; private ones the main one.
    act: x => (x.rule && x.rule.tracker === 'public' ? x.rule.act : cfg.act) === 'stop' ? 'stop' : 'remove',
    waiting: x => { if (x.cross) return ''; const b = busy.get(x.hash.toLowerCase()); if (b) return b;
      const a = off.find(o => !o.cats.length || o.cats.includes(String(x.cat || '').toLowerCase())); if (a) return `${a.name} is not answering, so it is not known whether it was imported`;
      return history.get(x.hash) || ''; },
    // Ratio keeper: a tracker that needs upload keeps its torrents seeding, even past their goal.
    needsUpload: h => { if (!rk.on || !rk.keep) return ''; const st = rkStatus(h); return st && st.status !== 'good' ? `${st.name} needs upload (ratio ${st.ratio != null ? st.ratio.toFixed(2) : '?'}): the ratio keeper keeps it seeding` : ''; },
  };
  let bonus = GOALS.decide(every, ctx, now);
  // The ones about to go are looked up in the apps' history; any that turn out not imported change the picture once more.
  for (const x of GOALS.dueList(every)) if (!x.cross) { const why = await notImported(x); if (why) history.set(x.hash, why); }
  if (history.size) bonus = GOALS.decide(every, ctx, now);
  const rows = every.filter(x => x.scope), active = activityCheck(every.filter(x => x.host), cfg), removed = [], errors = down.map(n => `${n} is not answering`); seedBonusLast = bonus;
  let due = GOALS.dueList(every);
  if (pick && pick !== 'due') {
    due = rows.filter(x => pick.has(x.sid + x.hash) && ['due', 'bonus', 'rare', 'ratio'].includes(x.fate));
    for (const x of due.filter(x => x.fate !== 'due' && !x.cross)) { const why = ctx.waiting(x) || await notImported(x); if (why) { errors.push(`${x.name}: ${why}`); x.fate = 'import'; } }
    due = due.filter(x => x.fate !== 'import');
  }
  for (const x of rows) x.act = ctx.act(x);
  if (dry || (!cfg.on && !pick)) return { rows, removed, bonus, active, errors };
  const svcFor = x => db.services.find(y => y.id === x.sid);
  // A torrent always seeds until its goal is met: one that stopped early (qBittorrent's own share limit, say) starts
  // again, and qBittorrent's limit is lifted for it. Tried again at most every 6 hours.
  // Private trackers only: public torrents follow "Stop or remove public torrents when done" and their own rule.
  const priv = r => r.rule && !r.rule.now && r.rule.tracker !== 'public';
  // Still short of the goal and seeding: qBittorrent's own share limit (and its "when reached" action) is lifted for
  // it, so qBittorrent cannot stop or remove it before the goal. Once per torrent.
  if (!pick) { const by = new Map(); for (const x of rows.filter(r => r.fate === 'seeding' && priv(r) && !seedLifted.has(r.sid + r.hash))) { const s = svcFor(x); if (s && s.type === 'qbittorrent') { if (!by.has(s)) by.set(s, []); by.get(s).push(x); } }
    for (const [s, l] of by) for (let i = 0; i < l.length; i += 100) { const part = l.slice(i, i + 100);
      try { await qb(s, '/api/v2/torrents/setShareLimits', { hashes: part.map(x => x.hash).join('|'), ratioLimit: -1, seedingTimeLimit: -1, inactiveSeedingTimeLimit: -1 }); part.forEach(x => seedLifted.add(x.sid + x.hash)); } catch {} } }
  if (!pick) for (const x of rows.filter(r => r.fate === 'stopped' && priv(r) && /^(paused|stopped)UP$/.test(r.state || ''))) {
    const s = svcFor(x), k = x.sid + x.hash; if (!s || Date.now() - (seedRestarted.get(k) || 0) < 6 * 3600e3) continue;
    seedRestarted.set(k, Date.now());
    try {
      if (s.type === 'qbittorrent') await qb(s, '/api/v2/torrents/setShareLimits', { hashes: x.hash, ratioLimit: -1, seedingTimeLimit: -1, inactiveSeedingTimeLimit: -1 }).catch(() => {});
      await torrentsDo(s, 'resume', [x.hash]); audit('system', 'Seeding again: its tracker\'s goal is not met yet', `${x.name} (${x.host}: ${x.why})`);
    } catch (e) { errors.push(`${x.name}: could not start it again (${e.message})`); }
  }
  if (!pick) for (const x of rows.filter(r => (r.bonus || r.rare) && !SEEDING_STATE.test(r.state))) {
    const s = svcFor(x); if (!s) continue;
    try { await torrentsDo(s, 'resume', [x.hash]); audit('system', x.bonus ? 'Seeding again for bonus points' : 'Seeding again: few other seeders', `${x.name} (${x.host})`); } catch (e) { errors.push(`${x.name}: could not start it again (${e.message})`); }
  }
  for (const x of due) {
    const s = svcFor(x); if (!s) continue; const why = GOALS.metBy(x.rule, x), stop = x.act === 'stop';
    // Its files stay when another torrent (a cross-seed on another tracker, say) seeds from the very same ones.
    const shared = !stop && cfg.files && GOALS.sharesFiles(x, all), files = !stop && !!cfg.files && !shared;
    try {
      await torrentsDo(s, stop ? 'pause' : 'delete', [x.hash], { files });
      // Asked before and still there: it was not really removed (said once, then tried again each time).
      const key = x.sid + x.hash, again = seedTried.get(key) || 0; seedTried.set(key, again + 1);
      if (again) { errors.push(`${x.name}: ${x.app} was asked to ${stop ? 'stop' : 'remove'} it and still has it`); if (again === 1) audit('system', 'A seeded torrent did not go', x.name); continue; }
      if (!stop) { x.gone = true; trkCache.delete(x.hash); }
      removed.push({ at: now, name: x.name, host: x.host, app: x.app, why: why + (stop ? ', stopped seeding' : ''), size: x.size, files, ...(shared ? { shared: true } : {}), ...(stop ? { stopped: true } : {}) });
    } catch (e) { errors.push(`${x.name}: ${e.message}`); audit('system', 'Could not remove a seeded torrent', x.name + ': ' + e.message); }
  }
  const here = new Set(every.map(x => x.sid + x.hash)); for (const k of seedTried.keys()) if (!here.has(k)) seedTried.delete(k);
  db.seedLast = { at: now, removed: removed.length, errors: errors.slice(0, 20).map(e => cut(e, 300)) };
  if (removed.length) db.seedLog = [...removed, ...(db.seedLog || [])].slice(0, 200);
  save();
  if (removed.length) {
    for (const r of removed) audit('system', r.stopped ? 'Stopped after seeding goal' : 'Removed after seeding goal', `${r.name} (${r.host}: ${r.why})`);
    const verb = removed.every(r => r.stopped) ? 'stopped' : removed.some(r => r.stopped) ? 'removed or stopped' : 'removed';
    if (!pick) feed('@admins', 'info', 'Seeding goals met', removed.length === 1 ? `${removed[0].name} was ${verb} (${removed[0].host}: ${removed[0].why})` : `${removed.length} torrents were ${verb} after meeting their trackers' seeding goals`, 'downloads');
  }
  return { rows, removed, bonus, active, errors };
}
const seedTried = new Map(), seedRestarted = new Map(), seedLifted = new Set();
// One run at a time, on a clock of its own: the other checks (a slow app, a long clean-up) cannot hold it up.
let seedRunning = null;
const seedRun = async (pick = null) => { while (pick && seedRunning) await seedRunning.catch(() => {}); return seedRunning || seedGo(pick); };
const seedGo = pick => (seedRunning = seedCheck(false, pick).catch(e => { db.seedLast = { at: Date.now(), removed: 0, errors: [cut(e.message, 300)] }; throw e; }).finally(() => { seedRunning = null; }));
function seedTick() { if (seedCfg().on && Date.now() - (mon.seedT || 0) >= SEED_MS) { mon.seedT = Date.now(); seedRun().catch(() => {}); } }

async function monitor() {
  if (mon.busy) return; mon.busy = true;
  try {
    const a = db.alerts || {}, safe = async f => { try { await f(); } catch {} }, now = Date.now() / 1000, sigOf = r => `${r.category}|${r.ratio}|${r.minutes}`;
    // ruTorrent and Deluge: a torrent that reaches 100% since the last look counts as finished (they give no finish time here).
    for (const s of db.services.filter(x => tclients.TYPES.includes(x.type))) await safe(async () => {
      const list = (await tclients.clientFor(s).list()).torrents, first = !mon.seeded[s.id]; mon.seeded[s.id] = 1; let added = false;
      for (const x of list) {
        if (x.progress < 1) continue;
        const key = x.hash + ':done';
        if (histKeys.has(key) || (first && db.history.some(h => h.hash === x.hash))) { histKeys.add(key); continue; }
        histKeys.add(key);
        if (first) continue;   // already finished before GoatMediaStackarr was watching
        added = true; db.history.push({ hash: x.hash, name: x.name, size: x.size, at: Date.now(), cat: x.category || '', svc: s.id });
        feed('@admins', 'download', 'Download finished', x.name, 'downloads');
        await notify('finished', 'Download finished', x.name).catch(() => {});
      }
      if (added) { if (db.history.length > 1000) db.history.splice(0, db.history.length - 1000); save(); }
    });
    for (const s of db.services.filter(x => x.type === 'qbittorrent')) await safe(async () => {
      const list = await qb(s, '/api/v2/torrents/info'), first = !mon.seeded[s.id]; mon.seeded[s.id] = 1; let added = false;
      for (const x of list) {
        if (x.progress >= 1 && x.completion_on > 0 && x.completion_on < 4e9 && now - x.completion_on < 2592000) {
          const key = x.hash + ':' + x.completion_on;
          if (!histKeys.has(key)) {
            histKeys.add(key); added = true;
            db.history.push({ hash: x.hash, name: x.name, size: x.size, at: x.completion_on * 1000, cat: x.category || '', svc: s.id });
            if (!first) feed('@admins', 'download', 'Download finished', x.name, 'downloads');
            if (!first) await notify('finished', 'Download finished', x.name).catch(() => {});
            if (!first && s.managed && csOn()) crossSeedAsk(x.hash).catch(() => {});
          }
        }
      }
      if (added) { db.history.sort((p, q) => p.at - q.at); if (db.history.length > 1000) db.history.splice(0, db.history.length - 1000); save(); }
    });
    await Promise.all(db.services.map(async s => {
      let ok = false; try { ok = await test(s); } catch {}
      const st = mon.up[s.id] || (mon.up[s.id] = { ok: true, n: 0 });
      // One slow answer is not "offline": an app counts as down after two missed checks in a row (about a minute).
      health[s.id] = { ok: ok || (st.ok && st.n < 1), t: Date.now() };
      uptNote(s.id, ok);
      if (ok) st.everOk = true;
      if (ok) { if (!st.ok) { feed('@admins', 'problem', 'App back online', s.name + ' is reachable again', 'health'); await notify('offline', 'App back online', s.name + ' is reachable again').catch(() => {}); if (isMS(s)) dcPost('status', `✅ ${s.name} is back. Sorry for the wait!`); } st.ok = true; st.n = 0; }
      else if (++st.n >= 2 && st.ok) { st.ok = false; feed('@admins', 'problem', 'App offline', s.name + ' is not responding', 'health'); await notify('offline', 'App offline', s.name + ' is not responding').catch(() => {}); if (isMS(s)) dcPost('status', `⚠️ ${s.name} is down right now. We know and are on it; it will be posted here when it is back.`); }
    }));
    afterUpdateCheck();
    if (Date.now() - (mon.healT || 0) >= HEAL_MS) { mon.healT = Date.now(); await safe(heal); }
    if (pubStopCfg().on) await safe(pubStop);
    if (mon.n % 2 === 0 && (db.seedRules || []).length) await safe(seedRulesRun);
    if (stuckCfg().on || stuckSeen.size) await safe(stuckCheck);
    if (diskCfg().on || db.diskPaused) await safe(diskGuard);
    if (saverCfg().on || saverJob) await safe(saverTick);
    if (recyCfg().on && !recyRun && Date.now() - ((db.recyLast || {}).at || 0) > 86400e3) recySync('schedule');
    if (rkCfg().on && Date.now() - (mon.ratioT || 0) >= RK_MS) { mon.ratioT = Date.now(); await safe(() => ratioTick()); }
    if (Date.now() - (mon.minuteT || 0) >= 60000) { mon.minuteT = Date.now(); await safe(() => guestTick()); await safe(() => gapsTick()); await safe(() => leavingTick()); await safe(() => powerTick()); await safe(() => energyTick()); await safe(() => loginTick()); await safe(() => flTick()); await safe(() => reportTick()); await safe(() => seasonTick()); }
    for (const s of db.services.filter(x => x.type === 'unraid')) await safe(async () => {
      const k = (await gql(s, '{ array { capacity { kilobytes { used total } } } }')).array.capacity.kilobytes, pct = +k.used / +k.total * 100, lim = a.diskPct || 90;
      if (pct >= lim && !mon.disk[s.id]) { mon.disk[s.id] = 1; feed('@admins', 'problem', 'Array almost full', pct.toFixed(0) + '% of the array is used', 'unraid'); await notify('disk', 'Array almost full', pct.toFixed(0) + '% of the array is used'); }
      else if (pct < lim - 3) mon.disk[s.id] = 0;
    });
    for (const s of db.services.filter(x => x.type === 'qbittorrent')) await safe(async () => {
      const v = await vpnStatus(s);
      if (v.vpn === false && !mon.vpn[s.id]) { mon.vpn[s.id] = 1; feed('@admins', 'problem', 'VPN not active', s.name + ' is not using the VPN', 'stack'); await notify('vpn', 'VPN not active', s.name + ' is not using the VPN'); }
      else if (v.vpn === true) mon.vpn[s.id] = 0;
    });
    await safe(() => fairShareTick());
    const th0 = db.settings.throttle || {}, held = th0.held || {};
    if (th0.on || Object.keys(held).length) await safe(async () => {
      let streams = 0; if (th0.on) for (const pl of db.services.filter(isMS)) streams += (await streamsOf(pl)).length;
      for (const s of db.services.filter(x => x.type === 'qbittorrent')) {
        const slow = Number(await qb(s, '/api/v2/transfer/speedLimitsMode')) === 1, ours = !!held[s.id];
        if (th0.on && streams > 0) { mon.idle[s.id] = 0; if (!slow && !ours) { await qb(s, '/api/v2/transfer/toggleSpeedLimitsMode', {}); db.settings.throttle.held = { ...held, [s.id]: 1 }; held[s.id] = 1; save(); audit('GoatMediaStackarr', 'Slowed downloads', `${streams} stream${streams === 1 ? '' : 's'} playing`); } }
        else if (ours && (!th0.on || (mon.idle[s.id] = (mon.idle[s.id] || 0) + 1) >= 2)) {
          // Inside the speed schedule's hours the slower speed is the schedule's: it stays.
          if (slow && !(await qbScheduleNow(s))) await qb(s, '/api/v2/transfer/toggleSpeedLimitsMode', {});
          delete held[s.id]; db.settings.throttle.held = { ...held }; save(); audit('GoatMediaStackarr', 'Restored download speed', 'No one is streaming');
        }
      }
    });
    // Sunday evening (7 pm): the kids' screen time of the week, to the alert channels that take it.
    if (db.users.some(u => u.kids)) await safe(async () => {
      const d = new Date(); d.setHours(19, 0, 0, 0); d.setDate(d.getDate() - d.getDay()); if (d.getTime() > Date.now()) d.setDate(d.getDate() - 7);
      db.settings.kidsWeek = db.settings.kidsWeek || {};
      if (!db.settings.kidsWeek.last) { db.settings.kidsWeek.last = Date.now(); save(); }
      else if (db.settings.kidsWeek.last < d.getTime()) { db.settings.kidsWeek.last = Date.now(); save(); await kidsWeekSend(); }
    });
    const wk = db.settings.weekly;
    if (wk && (wk.on || wk.everyone)) await safe(async () => {
      const d = new Date(); d.setHours(wk.hour ?? 9, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() - (wk.day ?? 0) + 7) % 7)); if (d.getTime() > Date.now()) d.setDate(d.getDate() - 7);
      if ((wk.last || 0) < d.getTime()) { wk.last = Date.now(); save(); await sendNews(); }
    });
    const sb = db.settings.stackBackup || {};
    // With a maintenance window, the automatic backups wait for it (and for nobody to be watching).
    const mw = maintCfg().on;
    if (GOAT_MANAGED && !DEMO && sb.on && new Date(sb.last || 0).toDateString() !== new Date().toDateString() && (mw ? await maintOk() : new Date().getHours() >= (sb.hour ?? 4))
      && (!sb.weekly || mw && maintCfg().day !== 7 || new Date().getDay() === (sb.day ?? 0))) await safe(async () => {
      sb.last = Date.now(); db.settings.stackBackup = sb; save();
      const r = await goatControl({ cmd: 'stack-backup', auto: true, keep: sb.keep || 7 });
      if (!r.ok) { feed('@admins', 'problem', 'Backup failed', r.error || '', 'settings'); notify('backup', 'Backup of the stack failed', r.error || '').catch(() => {}); }
    });
    if (GOAT_MANAGED) sbWatch();
    const bc = db.settings.backup || {};
    if (bc.on && new Date(bc.last || 0).toDateString() !== new Date().toDateString() && (mw ? await maintOk() : new Date().getHours() >= (bc.hour ?? 3))) await safe(async () => { backupNow(); });
    for (const [k, v] of tickets) if (v.exp < Date.now()) tickets.delete(k);
    if (mon.n % 10 === 0) uptSave();
    await safe(streamTick);
    await safe(trafficTick);
    if (mon.n % 4 === 1) await safe(pfTick);
    if (mon.n % 4 === 3) await safe(unraidHealthTick);
    if (mon.n % 4 === 0) await safe(recentWatch);
    if (mon.n % (+process.env.SYNC_EVERY || 30) === 5) safe(() => syncAll());
    if (mon.n % 4 === 2) await safe(importFailCheck);
    if (mon.n % 2 === 1) await safe(() => catLimitTick());
    { const e = +process.env.CAM_EVERY || 120; if (mon.n % e === 90 % e) await safe(camTick); }
    { const e = +process.env.PACK_EVERY || 240; if (mon.n % e === 150 % e && !maintCfg().on) await safe(packTick); }
    if (mon.n % 4 === 2) await safe(maintTick);
    if (mon.n % 20 === 11) await safe(followTick);
    { const e = +process.env.LOGALERT_EVERY || 10; if (mon.n % e === 7 % e) await safe(logAlertTick); }
    await safe(nlTick);
    if (mon.n % 120 === 0 && !DEMO) await safe(latestRelease);
    if (mon.n % 120 === 60 && (!DEMO || process.env.APPNEWS_TEST)) await safe(() => appNewsCheck(false));
    { const e = +process.env.DISK_SAMPLE_EVERY || 120; if (mon.n % e === 30 % e) await safe(diskSampleTick); }
    if (++mon.n % 2 === 0) await safe(refreshRequests);
    if (mon.n % 10 === 0) await safe(watchTick);
  } finally { mon.busy = false; }
}


// ---- What a status page shows (shared by the public link and the admin preview)
async function statusData(x) {
  const out = { name: x.name, at: Date.now(), note: x.note || '', look: x.look || 'auto' }, qs = db.services.filter(s => s.type === 'qbittorrent');
  if (x.scopes.apps) out.apps = db.services.map(s => ({ name: s.name, type: s.type, ok: health[s.id] ? health[s.id].ok : null, bars: uptBars(s.id), pct: uptPct(s.id) }));
  if (x.scopes.watching) { out.watching = { count: 0, kbps: 0, items: [] }; for (const s of db.services.filter(isMS)) { try {
    const l = (await mediaSessions(s)).filter(y => ['playing', 'buffering', 'paused'].includes(y.state)); out.watching.count += l.length; out.watching.kbps += l.reduce((a, y) => a + y.kbps, 0);
    out.watching.items.push(...l.slice(0, 6).map(y => ({ title: y.title, sub: y.sub, state: y.state, progress: y.progress }))); } catch {} } }
  if (x.scopes.traffic || x.scopes.downloads) for (const q of qs.slice(0, 1)) { try {
    const [ti, l] = await Promise.all([qb(q, '/api/v2/transfer/info'), x.scopes.downloads ? qb(q, '/api/v2/torrents/info') : Promise.resolve([])]);
    if (x.scopes.traffic) out.traffic = { dl: ti.dl_info_speed || 0, ul: ti.up_info_speed || 0 };
    if (x.scopes.downloads) out.downloads = l.filter(y => y.progress < 1).slice(0, 10).map(y => ({ name: y.name, progress: y.progress, state: y.state }));
  } catch {} }
  if (x.scopes.upcoming) { out.upcoming = []; const today = new Date().toISOString().slice(0, 10), end = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    for (const s of db.services.filter(y => y.type === 'sonarr' || y.type === 'radarr')) { try {
      const cal = await ext(s, `/api/v3/calendar?start=${today}&end=${end}${s.type === 'sonarr' ? '&includeSeries=true' : ''}`);
      for (const e of cal) out.upcoming.push({ title: s.type === 'sonarr' ? (e.series || {}).title : e.title, sub: s.type === 'sonarr' ? `S${String(e.seasonNumber).padStart(2, '0')}E${String(e.episodeNumber).padStart(2, '0')}` : 'Movie', date: e.airDateUtc || e.digitalRelease || e.physicalRelease || e.inCinemas });
    } catch {} }
    out.upcoming.sort((a, b) => String(a.date).localeCompare(String(b.date))); out.upcoming = out.upcoming.slice(0, 12); }
  return out;
}

// ---- Sign-in wallpapers: pictures you drop in <data folder>/wallpapers replace the built-in scenes ----
const WPD = path.join(DATA, 'wallpapers'), WPX = /^[\w][\w .()-]{0,80}\.(jpe?g|png|webp)$/i, WPM = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const wpList = () => { try { return fs.readdirSync(WPD).filter(f => WPX.test(f) && fs.statSync(path.join(WPD, f)).size < 12e6).sort().slice(0, 56); } catch { return []; } };
const wpMode = () => (db.settings || {}).loginArt === 'scenes' ? 'scenes' : 'library';

// ---- Library artwork: posters and backdrops for the dashboard, and cached backdrops for the sign-in page ----
const artCache = new Map();                       // service id -> { at, p }
const mediaUrl = (s, o, type) => {
  const i = (o.images || []).find(x => x.coverType === type); if (!i) return { url: '', local: '' };
  const lm = String(i.url || '').split('?')[0].match(/\/(MediaCover\/[\w./%-]+)$/), local = lm && !lm[1].includes('..') ? '/' + lm[1] : '';
  const remote = i.remoteUrl && /^(https:\/\/|data:image\/)/.test(i.remoteUrl) ? i.remoteUrl : '';
  return { url: remote || (local ? '/api/artimg?sid=' + s.id + '&p=' + encodeURIComponent(local) : ''), local };
};
function artItems(s) {
  const c = artCache.get(s.id); if (c && Date.now() - c.at < 6e5) return c.p;
  const tv = s.type === 'sonarr';
  const pr = ext(s, tv ? '/api/v3/series' : '/api/v3/movie', { signal: AbortSignal.timeout(60000) }).then(d => (Array.isArray(d) ? d : []).map(x => {
    const rt = x.ratings || {}, po = mediaUrl(s, x, 'poster'), fa = mediaUrl(s, x, 'fanart');
    return { sid: s.id, id: x.id, tv, title: cut(x.title, 120), year: x.year || 0, poster: po.url, fanart: fa.url, fl: fa.local, overview: cut(x.overview, 280),
      genres: (x.genres || []).slice(0, 3), rating: tv ? +rt.value || 0 : +((rt.imdb || {}).value || (rt.tmdb || {}).value || rt.value) || 0, added: x.added || '',
      status: x.status || '', maker: cut((tv ? x.network : x.studio) || '', 60), runtime: x.runtime || 0, cert: cut(x.certification, 12),
      have: tv ? (x.statistics || {}).episodeFileCount || 0 : (x.hasFile ? 1 : 0) };
  }).filter(x => x.poster || x.fanart));
  artCache.set(s.id, { at: Date.now(), p: pr }); pr.catch(() => artCache.delete(s.id)); return pr;
}
const shuffled = a => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const imgKind = b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'jpg' : b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'png' : b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : '';
// Gets one backdrop. Tries the app itself first (no internet needed; the key is sent as a header, then as a query for builds that only accept that), then the public address.
async function artBytes(s, x) {
  const tries = [];
  if (x.fl) { const u = s.url.replace(/\/+$/, '') + x.fl; tries.push([u, { headers: { 'X-Api-Key': s.apiKey } }], [u + '?apikey=' + encodeURIComponent(s.apiKey), {}]); }
  try { const u = new URL(x.fanart); if (u.protocol === 'https:' && !/^(localhost$|\[|\d+\.\d+\.\d+\.\d+$)/.test(u.hostname)) tries.push([u.href, {}]); } catch {}
  let last = 'no usable address';
  for (const [target, opt] of tries) {
    try {
      const r = await fetch(target, { signal: AbortSignal.timeout(25000), redirect: 'follow', ...opt });
      if (!r.ok) throw new Error('answered ' + r.status);
      const b = Buffer.from(await r.arrayBuffer());
      if (b.length < 4e3 || b.length > 9e6 || !imgKind(b)) throw new Error('not a usable picture');
      return { b, ext: imgKind(b) };
    } catch (e) { last = (e.name === 'TimeoutError' ? 'took too long' : e.message === 'fetch failed' ? 'could not connect' + (e.cause && e.cause.code ? ' (' + e.cause.code + ')' : '') : e.message); }
  }
  throw new Error(last);
}
const LIBWP = /^lib-[0-9a-f]{10}\.(jpg|png|webp)$/;
let wpBusy = false, wpKicked = 0, wpState = { at: 0, running: false, ok: false, count: 0, saved: 0, errors: [] };
async function wpSync(force) {
  if (DEMO || wpBusy || (wpMode() === 'scenes' && !force)) return wpState;
  wpBusy = true; wpState = { ...wpState, running: true };
  const st = { at: Date.now(), running: false, ok: false, count: 0, saved: 0, errors: [] }, note = m => { if (st.errors.length < 4 && !st.errors.includes(m)) st.errors.push(m); };
  try {
    const svcs = db.services.filter(s => ['sonarr', 'radarr'].includes(s.type)), by = Object.fromEntries(svcs.map(s => [s.id, s]));
    if (!svcs.length) note('Add Sonarr or Radarr in Settings, then Apps.');
    const items = (await Promise.all(svcs.map(s => artItems(s).catch(e => { note(`${s.name}: ${e.message}`); return []; })))).flat().filter(x => x.fanart || x.fl);
    if (svcs.length && !items.length && !st.errors.length) note('Your library has no backdrops yet.');
    if (items.length) {
      fs.mkdirSync(WPD, { recursive: true });
      const have = fs.readdirSync(WPD).filter(f => LIBWP.test(f)), keep = new Set(), queue = shuffled(items).slice(0, 48); let tried = 0;
      const worker = async () => {
        while (queue.length && keep.size < 16 && tried < 40) {
          const x = queue.shift(), h = th(x.sid + ':' + x.id).slice(0, 10), old = have.find(f => f.startsWith('lib-' + h + '.')); tried++;
          if (old) { keep.add(old); continue; }
          try { const { b, ext: e } = await artBytes(by[x.sid], x), n = `lib-${h}.${e}`; fs.writeFileSync(path.join(WPD, n), b); keep.add(n); st.saved++; }
          catch (e) { note(`${x.title}: ${e.message}`); }
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (keep.size >= 4) for (const f of have) if (!keep.has(f)) { try { fs.unlinkSync(path.join(WPD, f)); } catch {} }   // rotate: drop old ones only once enough new ones are saved
      st.count = keep.size;
    }
    st.ok = wpList().some(f => LIBWP.test(f));
  } catch (e) { note(e.message); } finally { wpBusy = false; wpState = st; console.log(`[wallpapers] ${st.ok ? 'ready' : 'no pictures yet'}: saved ${st.saved}, using ${st.count}` + (st.errors.length ? '. ' + st.errors[0] : '')); }
  return wpState;
}
const wpKick = () => { if (Date.now() - wpKicked > 6e4) { wpKicked = Date.now(); wpSync(); } };

// ---- Password recovery by email ----
const RESET_MS = 30 * 60e3, failsRst = {}, askRst = {};
const mailer = () => ((db.alerts || {}).channels || []).find(c => c.type === 'email' && !channels.problem(c));
const baseUrl = () => String(process.env.PUBLIC_URL || (db.settings || {}).publicUrl || '').replace(/\/+$/, '');
const sendRecovery = (c, to, subject, text) => require('./lib/smtp').sendMail({ host: c.host, port: c.port, secure: c.secure, user: c.user, pass: c.pass, from: c.from, insecure: !!c.insecure, to, subject, text });

// ---- Sign in with Plex: people open Plex's own sign-in window (so GoatMediaStackarr never sees their password and keeps no Plex token),
// then GoatMediaStackarr checks that their Plex account can reach YOUR Plex server and signs them in to a regular (never admin) profile. ----
const PLEXTV = () => String(process.env.PLEX_TV_URL || (DEMO ? `http://127.0.0.1:${PORT}/__demo/plextv` : 'https://plex.tv')).replace(/\/+$/, '');
const PLEXAUTH = () => process.env.PLEX_AUTH_URL || (DEMO ? '/__demo/plextv/auth' : 'https://app.plex.tv/auth');
function plexCid() { if (!db.settings.plexClientId) { db.settings.plexClientId = crypto.randomBytes(16).toString('hex'); save(); } return db.settings.plexClientId; }
async function ptv(pth, opt = {}) {
  const r = await fetch(PLEXTV() + pth, { signal: AbortSignal.timeout(10000), ...opt, headers: { Accept: 'application/json', 'X-Plex-Product': 'GoatMediaStackarr', 'X-Plex-Version': VERSION, 'X-Plex-Client-Identifier': plexCid(), 'X-Plex-Device-Name': 'GoatMediaStackarr', 'X-Plex-Platform': 'Web', ...(opt.headers || {}) } });
  if (!r.ok) throw new Error('plex.tv answered ' + r.status);
  return r.json();
}
const PLEX_PERMS = { add: false, control: false, remove: false, request: true };
function plexCfg() {
  const c = db.settings.plexLogin || {}, s = db.services.find(x => x.id === c.sid && x.type === 'plex') || db.services.find(x => x.type === 'plex');
  return { on: !!c.on && !!s, sid: s ? s.id : '', s, auto: c.auto !== false,
    access: (Array.isArray(c.access) ? c.access : db.services.filter(x => x.type === 'seerr').map(x => x.id)).filter(a => db.services.some(x => x.id === a)),
    perms: { ...PLEX_PERMS, ...(c.perms || {}) }, hide: cleanHide(c.hide) };
}
const plexPend = new Map(), plexAsk = {}, plexBad = {};
class PlexDeny extends Error { constructor(m, code = 403) { super(m); this.code = code; } }
// ---------- The friends' status page (/status).
const STATUS_TYPES = ['plex', 'jellyfin', 'emby', 'seerr', 'tautulli', 'sonarr', 'radarr', 'lidarr', 'prowlarr', 'bazarr', 'qbittorrent', 'sabnzbd', 'nzbget', 'deluge', 'rutorrent', 'transmission', 'unraid', 'audiobookshelf', 'wizarr'];
const STATUS_DEFAULT = ['plex', 'jellyfin', 'emby', 'seerr'];
const statusCfg = () => { const c = db.settings.status || {}; return { on: !!c.on, title: c.title || '', note: c.note || '', apps: Array.isArray(c.apps) ? c.apps : null, downloads: c.downloads !== false }; };
const statusApps = c => db.services.filter(x => STATUS_TYPES.includes(x.type) && (c.apps ? c.apps.includes(x.id) : STATUS_DEFAULT.includes(x.type)));
const friendStatus = c => {
  const own = { plex: 'Watching (Plex)', jellyfin: 'Watching (Jellyfin)', emby: 'Watching (Emby)', seerr: 'Requests' };
  const apps = statusApps(c).map(x => ({ name: own[x.type] && db.services.filter(y => y.type === x.type).length === 1 ? own[x.type] : x.name, ok: health[x.id] ? !!health[x.id].ok : null, since: health[x.id] ? health[x.id].since || null : null, pct: uptPct(x.id), bars: uptBars(x.id) }));
  if (c.downloads) { const dl = db.services.filter(x => ['sonarr', 'radarr', 'qbittorrent', 'sabnzbd', 'prowlarr'].includes(x.type) && health[x.id]);
    if (dl.length) apps.push({ name: 'New downloads', ok: dl.every(x => health[x.id].ok), since: null, pct: null, bars: null, group: true }); }
  const known = apps.filter(a => a.ok != null), down = known.filter(a => !a.ok);
  return { title: c.title || (db.settings.brand && db.settings.brand.name) || 'Our media server', note: c.note, at: Date.now(), state: !known.length ? 'unknown' : !down.length ? 'up' : down.length === known.length ? 'down' : 'some', apps };
};
function friendStatusHtml(d) {
  const e = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const head = { up: ['Everything is working', '#3ecf8e'], some: ['Some things are not working', '#ffb347'], down: ['The server is down', '#ff5f6d'], unknown: ['Checking…', '#8a93a6'] }[d.state];
  const bar = b => b ? `<div class="bars" aria-hidden="true">${b.map(v => `<i style="background:${v == null ? 'var(--empty)' : v >= .99 ? '#3ecf8e' : v >= .9 ? '#ffb347' : '#ff5f6d'}"></i>`).join('')}</div>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#0e131d"><link rel="icon" href="/favicon.png">
<title>${e(d.title)}: status</title><style>
:root{color-scheme:dark;--bg:#0b0e15;--card:#141925;--line:#ffffff14;--text:#eef1f6;--mute:#8a93a6;--empty:#262b38}
@media(prefers-color-scheme:light){:root{color-scheme:light;--bg:#f3f4f8;--card:#fff;--line:#0000001a;--text:#141925;--mute:#5d6577;--empty:#e3e6ee}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:max(24px,env(safe-area-inset-top)) 16px 40px}
main{max-width:640px;margin:0 auto}h1{font-size:20px;margin:0 0 18px;font-weight:650;opacity:.85}
.hero{display:flex;gap:14px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:18px;padding:20px 22px;margin-bottom:16px}
.dot{width:16px;height:16px;border-radius:50%;flex:none;box-shadow:0 0 0 6px color-mix(in srgb,currentColor 18%,transparent)}
.hero b{font-size:21px}.note{background:var(--card);border:1px solid var(--line);border-left:4px solid #ffb347;border-radius:14px;padding:12px 16px;margin-bottom:16px;white-space:pre-wrap}
.app{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 16px;margin-bottom:10px}
.row{display:flex;align-items:center;gap:10px}.grow{flex:1;min-width:0}.mute{color:var(--mute);font-size:14px}
.st{font-size:14px;font-weight:600;padding:2px 10px;border-radius:999px}.ok{color:#3ecf8e;background:#3ecf8e1f}.bad{color:#ff5f6d;background:#ff5f6d1f}.unk{color:var(--mute);background:#8a93a61f}
.bars{display:flex;gap:2px;margin-top:10px;height:22px}.bars i{flex:1;border-radius:3px}
footer{margin-top:22px;color:var(--mute);font-size:13px;text-align:center}</style></head><body><main>
<h1>${e(d.title)}</h1>
<div class="hero" style="color:${head[1]}"><span class="dot" style="background:${head[1]}"></span><div><b style="color:var(--text)">${head[0]}</b><div class="mute">Checked every 30 seconds · <span id="t">just now</span></div></div></div>
${d.note ? `<div class="note">${e(d.note)}</div>` : ''}
${d.apps.map(a => `<div class="app"><div class="row"><b class="grow">${e(a.name)}</b>${a.pct != null ? `<span class="mute">${a.pct}% up, 2 days</span>` : ''}<span class="st ${a.ok == null ? 'unk' : a.ok ? 'ok' : 'bad'}">${a.ok == null ? 'Unknown' : a.ok ? 'Working' : 'Down'}</span></div>${bar(a.bars)}</div>`).join('') || '<p class="mute">Nothing to show yet.</p>'}
<footer>Each bar is an hour, newest on the right. This page updates by itself.</footer></main>
<script>const at=${d.at};setInterval(()=>{const s=Math.round((Date.now()-at)/1000);document.getElementById('t').textContent=s<60?'just now':Math.round(s/60)+' min ago';if(s>=60)location.reload()},10000)</script></body></html>`;
}
// Turns a Plex token into a GoatMediaStackarr profile (found, linked or created). The token is thrown away afterwards.
// ---------- Invites
const inviteViaPlex = x => !!(x && (x.viaPlex || plexOnly()));
function inviteLive(code) {
  const x = db.invites.find(l => same(l.hash, th(code)));
  return x && (!x.exp || x.exp > Date.now()) && (!x.max || (x.used || 0) < x.max) ? x : null;
}
// What an invite gives the profile made with it.
function inviteApply(u, x) {
  u.access = (x.access || []).filter(a => db.services.some(s2 => s2.id === a));
  if (x.perms) u.perms = { ...x.perms };
  if (x.reqLimit) u.reqLimit = { ...x.reqLimit };
  if (x.autoApprove) u.autoApprove = true;
  if (x.kids) u.kids = { age: x.kids.age };
  if (x.guestDays > 0) u.guestUntil = Date.now() + x.guestDays * 864e5;   // a guest pass: ends by itself
}
// Joining with a Plex invite: who they are comes from Plex, the libraries the invite shares are shared with that Plex
// account, and the profile signs in with Plex from then on (it has no password of its own). Someone who already has a
// profile with this Plex account is just signed in.
async function plexJoin(token, x, info) {
  const who = await ptv('/api/v2/user', { headers: { 'X-Plex-Token': token } });
  const pid = String(who.uuid || who.id || ''), pname = cut(who.username || who.title || '', 60).trim(), email = cut(String(who.email || ''), 120).trim();
  if (!pid || !pname) throw new PlexDeny('Plex did not say who you are. Please try again.', 502);
  const had = db.users.find(y => y.plex && y.plex.id === pid);
  if (had) { audit(had.name, 'Signed in with Plex (from an invite)', info.ip); return had; }
  let name = pname, n = 1; while (db.users.some(y => y.name.trim().toLowerCase() === name.toLowerCase())) name = `${pname} (Plex${n > 1 ? ' ' + n : ''})`, n++;
  const u = mkUser(name, crypto.randomBytes(24).toString('hex'), 'user'); inviteApply(u, x);
  u.plex = { id: pid, name: pname }; u.plexName = pname; if (email) u.email = email;
  u.invite = x.id; db.users.push(u); x.used = (x.used || 0) + 1; x.people = [...(x.people || []), name].slice(-50);
  const w = u.welcome = { at: Date.now(), note: x.welcome || '', by: x.by || '', viaPlex: true };
  if (x.plex && x.plex.on) { w.plex = { email: email || pname };
    try { w.plex.libs = await plexShareInvite(email || pname, x.plex.libs || []); w.plex.ok = true; } catch (e) { w.plex.error = e.message; } }
  if (x.jellyfin) w.jellyfin = { error: 'A Jellyfin account needs a password; make it by hand for Plex invites.' };
  save();
  if (w.plex && w.plex.error) feed('@admins', 'problem', 'Invite: something to finish by hand', `${name}: Plex sharing (${w.plex.error})`, 'set:users');
  audit(name, 'Joined with a Plex invite', (x.label || x.id) + ' · ' + info.ip);
  feed('@admins', 'user', 'New profile', `${name} joined with Plex ${x.label ? 'and the invite "' + x.label + '"' : 'and an invite'}`, 'set:users');
  return u;
}
async function plexProfile(token) {
  const cfg = plexCfg(); if (!cfg.on) throw new PlexDeny('Sign in with Plex is turned off.');
  const h = { 'X-Plex-Token': token }, who = await ptv('/api/v2/user', { headers: h });
  const pid = String(who.uuid || who.id || ''), pname = cut(who.username || who.title || '', 60).trim();
  if (!pid || !pname) throw new PlexDeny('Plex did not say who you are. Please try again.', 502);
  let mid = ''; try { mid = ((await (await fetch(cfg.s.url.replace(/\/+$/, '') + '/identity', { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json', 'X-Plex-Token': cfg.s.apiKey || '' } })).json()).MediaContainer || {}).machineIdentifier || ''; } catch {}
  if (!mid) throw new PlexDeny('GoatMediaStackarr could not reach the Plex server to check your access. Ask the server owner.', 502);
  const res = await ptv('/api/v2/resources?includeHttps=1&includeRelay=1', { headers: h });
  const srvRes = (Array.isArray(res) ? res : []).find(x => x.clientIdentifier === mid && /server/.test(x.provides || ''));
  if (!srvRes) throw new PlexDeny('This Plex account does not have access to this Plex server.');
  let u = db.users.find(x => x.plex && x.plex.id === pid);
  if (!u) { u = db.users.find(x => !x.plex && x.role === 'user' && x.plexName && x.plexName.toLowerCase() === pname.toLowerCase()); if (u) u.plex = { id: pid, name: pname }; }
  if (!u) {
    if (!cfg.auto) throw new PlexDeny(`The server owner has not added you yet. Ask them to add the Plex name "${pname}".`);
    let name = pname, n = 1; while (db.users.some(x => x.name.trim().toLowerCase() === name.toLowerCase())) name = `${pname} (Plex${n > 1 ? ' ' + n : ''})`, n++;
    u = mkUser(name, crypto.randomBytes(24).toString('hex'), 'user'); u.access = cfg.access; u.perms = cfg.perms; u.plex = { id: pid, name: pname };
    db.users.push(u); audit('GoatMediaStackarr', 'Created a profile from Plex', name);
  }
  // An admin signs in with Plex only with the Plex account they linked themselves (Settings, Account).
  if (u.role === 'admin' && !(u.plex && u.plex.id === pid && u.plex.linked)) throw new PlexDeny('Admins sign in with their GoatMediaStackarr password, or link their Plex account first (Settings, Account, Plex).');
  u.plex.name = pname; { const em = cut(String(who.email || ''), 120).trim(); if (em && !u.email) u.email = em; }   // so Membarr's invites find the profile
  u.plexLibs = await plexLibs(cfg.s, srvRes.accessToken || ''); { const rr = await plexRestrict(cfg.s, who.id, pname); if (rr) u.plexRules = rr; } save();
  return u;
}

const goatServer = http.createServer(async (req, res) => {
  const p = new URL(req.url, 'http://x').pathname, m = req.method;
  res.secure = !!req.socket.encrypted || (TRUST && req.headers['x-forwarded-proto'] === 'https');
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' https://www.gstatic.com; connect-src 'self'; media-src 'self' blob:; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if (res.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  res.info = { ua: cut(req.headers['user-agent'], 200), ip: ipOf(req) };
  if (DEMO && p.startsWith('/__demo/')) return demo.handle(req, res, req.url.slice(7));
  if (p.startsWith('/wallpapers/') && (m === 'GET' || m === 'HEAD')) {
    let n = ''; try { n = decodeURIComponent(p.slice(12)); } catch {}
    if (!n || !wpList().includes(n)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': WPM[n.split('.').pop().toLowerCase()], 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    return fs.createReadStream(path.join(WPD, n)).pipe(res);
  }
  // The Android app's passkeys: Android only lets the app use passkeys for this address when the address says the app is
  // its own (Digital Asset Links). The fingerprint is the app's signing key (the one in the repository).
  if (p === '/.well-known/assetlinks.json' && (m === 'GET' || m === 'HEAD')) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
      target: { namespace: 'android_app', package_name: 'com.bdlnaredi.goatstack', sha256_cert_fingerprints: APP_CERTS } }]));
  }
  if (p.startsWith('/site/')) return siteHandle(req, res, p).catch(() => { if (!res.headersSent) { res.writeHead(500); res.end(); } });
  if (p.startsWith('/engines/')) {
    const t = goatTarget(req.url);
    if (!t) return send(res, 404, { error: 'Not found' });
    if (t.key === 'qbittorrent' && !goatAdmin(req) && p.startsWith('/engines/qbittorrent/api/v2/')) return qbOutside(req, res, t).catch(() => { if (!res.headersSent) { res.writeHead(500); res.end(); } });
    if (!goatAdmin(req) && !goatKeyOk(req, t) && !fbPublic(req, t)) { res.writeHead(302, { Location: '/' }); return res.end(); }
    if (t.bare) { res.writeHead(301, { Location: '/engines/' + t.key + '/' }); return res.end(); }
    return goatProxy(req, res, t);
  }
  if (!p.startsWith('/api/')) {
    // The status page for friends: is everything up? No sign-in, nothing but the apps the admin picked. Off until turned on.
    if ((p === '/status' || p === '/status.json') && m === 'GET') {
      const c = statusCfg(); if (!c.on) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
      const d = friendStatus(c);
      if (p === '/status.json') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }); return res.end(JSON.stringify(d)); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; script-src 'unsafe-inline'; connect-src 'self'" });
      return res.end(friendStatusHtml(d));
    }
    if (/^\/s\/[\w-]{20,64}$/.test(p)) { res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); return res.end(fs.readFileSync(path.join(PUB, 'status.html'))); }
    const fp = path.join(PUB, p), mime = { '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(fp)];
    if (p !== '/' && mime && fp.startsWith(PUB + path.sep) && fs.existsSync(fp)) {
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      return res.end(fs.readFileSync(fp));
    }
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' });
    return res.end(fs.readFileSync(path.join(__dirname, 'public', 'index.html')));
  }
  if (m !== 'GET' && m !== 'HEAD' && req.headers.origin) {
    let ok = false;
    try { const o = new URL(req.headers.origin).host, host = (TRUST && req.headers['x-forwarded-host']) || req.headers.host; ok = o === host || (process.env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean).includes(req.headers.origin); } catch {}
    if (!ok) return send(res, 403, { error: 'Blocked a request from another website' });
  }
  try {
    const token = ((req.headers.cookie || '').match(/sid=(\w+)/) || [])[1];
    const sess = sessions.get(th(token)), me0 = db.users.find(u => sess && u.id === sess.uid);
    // A guest pass that ended: signed out.
    if (me0 && guestOver(me0)) { for (const [k, v] of [...sessions]) if (v.uid === me0.id) sessions.delete(k); saveSess(); }
    const me = me0 && !guestOver(me0) ? me0 : undefined;
    if (me && Date.now() - sess.seen > 60000) sess.seen = Date.now();
    const setup = !db.users.length;
    if (p === '/api/health') return send(res, 200, { ok: true, version: VERSION });
    // Back from Google's sign-in (through the GitHub Pages forwarding page). No session cookie comes along (it is only
    // sent from this site's own pages), so the state, kept by this server and used once, is what lets it in.
    if (p === CLOUD.RETURN_PATH && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, escHtml = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), page = (title, msg, ok) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
        res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(title)}</title><body style="font:16px system-ui,sans-serif;max-width:32em;margin:15vh auto;padding:0 16px;color-scheme:light dark"><h2>${escHtml(title)}</h2><p>${escHtml(msg)}</p><p><a href="/settings/backup">Back to GoatMediaStackarr</a></p>${ok ? '<script>setTimeout(function(){location.replace("/settings/backup")},800)</script>' : ''}`); };
      if (q.get('error')) return page('Google Drive was not connected', q.get('error') === 'access_denied' ? 'You did not allow access. Connect Google Drive again to try once more.' : 'Google said: ' + cut(q.get('error_description') || q.get('error'), 200), false);
      try {
        const r2 = await CLOUD.googleFinish(q.get('state'), q.get('code'));
        db.settings.cloud = { ...CLOUD.clean({ type: 'drive' }, {}), on: true, connected: true, account: cut(r2.account, 120), folder: (db.settings.cloud || {}).folder || 'GoatMediaStackarr', keep: (db.settings.cloud || {}).keep || 7 };
        save(); audit(r2.account, 'Connected cloud backup', 'Google Drive');
        return page('Google Drive connected', 'Backups will be copied there. Taking you back…', true);
      } catch (e) { return page('Google Drive was not connected', e.message, false); }
    }
    // What changed in each version, for the "What's new" page.
    if (p === '/api/changelog' && m === 'GET') return send(res, 200, { current: VERSION, versions: changelog.read(VERSION) });
    // The FAQ (docs/FAQ.md), for the FAQ page in Settings and in the app.
    if (p === '/api/faq' && m === 'GET') return send(res, 200, { sections: faq.read() });
    if (p === '/api/wallpapers' && m === 'GET') { if (!DEMO && wpMode() === 'library' && !wpList().some(f => LIBWP.test(f)) && !wpBusy) wpKick(); return send(res, 200, wpMode() === 'scenes' ? [] : DEMO ? demo.fanarts() : wpList()); }
    if (p === '/api/me') return send(res, 200, { setup, setupCode: setup && !!SETUP_TOKEN, version: VERSION, demo: DEMO, goat: !!GOAT_MANAGED, crossSeed: !!GOAT_MANAGED && csOn(), plexLogin: plexCfg().on, plexOnly: plexOnly(), iconBase: String(process.env.ICON_BASE == null ? 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/' : process.env.ICON_BASE).replace(/[^\w:/.@-]/g, ''), recovery: !DEMO && !!(mailer() && baseUrl()), user: me ? pubUser(me) : null });

    if (p === '/api/setup' && m === 'POST') {
      if (!setup) return send(res, 403, { error: 'Already set up' });
      const b = await readBody(req);
      if (SETUP_TOKEN && !same(b.token, SETUP_TOKEN)) return send(res, 403, { error: 'That setup code is not right' });
      if (!b.name || (b.password || '').length < 8) return send(res, 400, { error: 'Enter a name and a password of 8+ characters' });
      const u = mkUser(b.name, b.password, 'admin'); db.users.push(u); save(); return login(res, u);
    }
    if (p === '/api/plexlogin/start' && m === 'POST') {
      // Joining with a Plex invite: the invite says it may, even while Sign in with Plex is off.
      const lb0 = await readBody(req), inv = lb0 && lb0.invite ? inviteLive(String(lb0.invite)) : null;
      if (lb0 && lb0.invite && !inv) return send(res, 404, { error: 'This invite link is not valid any more. Ask for a new one.' });
      if (inv && !inviteViaPlex(inv)) return send(res, 400, { error: 'This invite is for a name and password.' });
      if (!plexCfg().on && !inv) return send(res, 403, { error: 'Sign in with Plex is turned off.' });
      const ip = ipOf(req), now = Date.now(), a = plexAsk[ip] = (plexAsk[ip] || []).filter(t => now - t < 600000);
      if (a.length >= 15) return send(res, 429, { error: 'Too many tries. Wait a few minutes.' });
      a.push(now); for (const [k, v] of plexPend) if (now - v.at > 600000) plexPend.delete(k);
      if (plexPend.size > 300) return send(res, 429, { error: 'Busy. Try again in a minute.' });
      let pin; try { pin = await ptv('/api/v2/pins?strong=true', { method: 'POST' }); } catch (e) { return send(res, 502, { error: 'Could not reach plex.tv: ' + e.message }); }
      if (!pin || !pin.id || !pin.code) return send(res, 502, { error: 'plex.tv gave an unexpected answer.' });
      const lb = lb0, linkFor = lb && lb.link && me ? me.id : '';
      const ticket = crypto.randomBytes(18).toString('hex'); plexPend.set(ticket, { id: String(Math.round(+pin.id)), at: now, ...(linkFor ? { link: linkFor } : {}), ...(inv ? { invite: inv.id } : {}) });
      return send(res, 200, { ticket, url: `${PLEXAUTH()}#?clientID=${encodeURIComponent(plexCid())}&code=${encodeURIComponent(pin.code)}&context%5Bdevice%5D%5Bproduct%5D=GoatMediaStackarr` });
    }
    if (p === '/api/plexlogin/poll' && m === 'GET') {
      const tk = String(new URL(req.url, 'http://x').searchParams.get('t') || ''), e = plexPend.get(tk);
      if (!e || Date.now() - e.at > 600000) { plexPend.delete(tk); return send(res, 410, { error: 'That sign-in timed out. Please start again.' }); }
      const ip = ipOf(req);
      try {
        const pin = await ptv('/api/v2/pins/' + e.id);
        if (!pin || !pin.authToken) return send(res, 200, { pending: true });
        plexPend.delete(tk);
        if (e.link) {
          // Linking: this Plex account becomes the signed-in profile's own, so it can sign in with Plex from now on.
          const owner = userOf(e.link); if (!owner) return send(res, 410, { error: 'Please sign in again.' });
          const who = await ptv('/api/v2/user', { headers: { 'X-Plex-Token': String(pin.authToken) } }), pid = String(who.uuid || who.id || ''), pname = cut(who.username || who.title || '', 60).trim();
          if (!pid) return send(res, 502, { error: 'Plex did not say who you are. Please try again.' });
          const other = db.users.find(x => x.id !== owner.id && x.plex && x.plex.id === pid);
          if (other) return send(res, 400, { error: `That Plex account already belongs to the profile ${other.name}.` });
          owner.plex = { id: pid, name: pname, linked: true }; save(); audit(owner.name, 'Linked a Plex account', pname);
          return send(res, 200, { linked: true, name: pname, user: pubUser(owner) });
        }
        if (e.invite) {
          const x = db.invites.find(l => l.id === e.invite), live = x && (!x.exp || x.exp > Date.now()) && (!x.max || (x.used || 0) < x.max);
          if (!live) return send(res, 410, { error: 'This invite has expired or been used up. Ask for a new one.' });
          const u = await plexJoin(String(pin.authToken), x, res.info);
          return login(res, u, 'plex');
        }
        const u = await plexProfile(String(pin.authToken));
        audit(u.name, 'Signed in with Plex', res.info.ip); return login(res, u, 'plex');
      } catch (x) {
        if (x instanceof PlexDeny) { plexPend.delete(tk); const f = plexBad[ip] = plexBad[ip] || { n: 0, t: 0 }; f.n++; f.t = Date.now(); audit('?', 'Plex sign-in refused', cut(x.message, 80) + ' ' + ip); return send(res, x.code, { error: x.message }); }
        return send(res, 502, { error: 'Could not check with Plex: ' + cut(x.message, 120) });
      }
    }
    if (p === '/api/forgot' && m === 'POST') {
      const ip = ipOf(req), now = Date.now(), a = askRst[ip] = (askRst[ip] || []).filter(t => now - t < 900000);
      if (a.length >= 5) return send(res, 429, { error: 'Too many requests. Try again in 15 minutes.' });
      a.push(now);
      const b = await readBody(req), who = cut(b.who, 120).trim().toLowerCase();
      send(res, 200, { ok: true });                    // always the same answer, so nobody can find out which names exist
      if (DEMO || !who) return;
      const u = db.users.find(x => x.name.trim().toLowerCase() === who || (x.email && x.email.toLowerCase() === who)), mc = mailer(), base = baseUrl();
      if (!u || !u.email || !mc || !base || (u.reset && now - (u.reset.at || 0) < 60000)) return;
      const token = crypto.randomBytes(32).toString('base64url');
      u.reset = { h: th(token), exp: now + RESET_MS, at: now }; save(); audit(u.name, 'Asked for a password reset email', res.info.ip);
      sendRecovery(mc, u.email, 'Reset your GoatMediaStackarr password', `Hi ${u.name},\n\nSomeone asked to reset the GoatMediaStackarr password for this profile. To choose a new password, open this link within 30 minutes:\n\n${base}/#reset=${token}\n\nIf this was not you, ignore this message. Nothing changes until the link is used.\n`)
        .catch(e => audit(u.name, 'Could not send the reset email', cut(e.message, 120)));
      return;
    }
    if (p === '/api/reset' && m === 'POST') {
      if (DEMO) return send(res, 403, { error: 'This is turned off in the demo' });
      const ip = ipOf(req), now = Date.now(), fl = failsRst[ip] || { n: 0, t: 0 }; if (now - fl.t > 600000) fl.n = 0;
      if (fl.n >= 10) return send(res, 429, { error: 'Too many attempts. Try again in 10 minutes.' });
      const b = await readBody(req), t = th(b.token || ''), u = db.users.find(x => x.reset && same(x.reset.h, t));
      if (!u || u.reset.exp < now) { fl.n++; fl.t = now; failsRst[ip] = fl; return send(res, 400, { error: 'This reset link is not valid or has expired. Ask for a new one.' }); }
      if ((b.password || '').length < 8) return send(res, 400, { error: 'Password must be 8+ characters' });
      u.salt = uid(); u.hash = hash(b.password, u.salt); delete u.reset; save();
      for (const [k, v] of [...sessions]) if (v.uid === u.id) sessions.delete(k);
      saveSess(); audit(u.name, 'Reset the password by email', res.info.ip);
      return send(res, 200, { ok: true, twofa: !!(u.totp && u.totp.on) });
    }
    if (p === '/api/login' && m === 'POST') {
      const ip = ipOf(req), fl = fails[ip] || { n: 0, t: 0 };
      if (Date.now() - fl.t > 600000) fl.n = 0;
      if (fl.n >= 8) return send(res, 429, { error: 'Too many attempts. Try again in 10 minutes.' });
      const b = await readBody(req), u = db.users.find(x => x.name.trim().toLowerCase() === (b.name || '').trim().toLowerCase());
      if (!(u ? crypto.timingSafeEqual(Buffer.from(hash(b.password || '', u.salt)), Buffer.from(u.hash)) : (hash(b.password || '', 'x'), false)))
        { fl.n++; fl.t = Date.now(); fails[ip] = fl; audit(cut(b.name, 40) || '?', 'Failed sign-in', ip); return send(res, 401, { error: 'Wrong name or password' }); }
      delete fails[ip];
      if (guestOver(u)) return send(res, 403, { error: 'Your guest pass has ended. Ask the person who invited you for a new one.', guest: true });
      if (plexOnly() && u.role !== 'admin') { audit(u.name, 'Turned away: Plex only', ip); return send(res, 403, { error: PLEX_ONLY_MSG, plexOnly: true }); }
      if (tfaRequired(u) && !(u.totp && u.totp.on) && (u.passkeys || []).length) return send(res, 401, { error: 'Sign in with your passkey: two-step sign-in is required for you, and your passkey is your second step.' });
      if (u.totp && u.totp.on) { const tk = crypto.randomBytes(16).toString('hex'); tickets.set(tk, { uid: u.id, exp: Date.now() + 300000, n: 0 }); return send(res, 200, { twofa: true, ticket: tk }); }
      audit(u.name, 'Signed in', res.info.ip);
      return login(res, u);
    }
    // Passkeys: sign in with Face ID, a fingerprint, Windows Hello or a security key, no password. The browser picks the
    // passkey (each one carries who it belongs to); a passkey stands in for the password and the two-step code.
    if (p === '/api/passkeys/login/start' && m === 'POST') {
      const rpId = rpOf(req), challenge = WA.b64u(crypto.randomBytes(32)), ticket = crypto.randomBytes(16).toString('hex');
      for (const [k, v] of pkTickets) if (v.exp < Date.now()) pkTickets.delete(k);
      if (pkTickets.size > 500) return send(res, 429, { error: 'Too many sign-ins at once. Try again in a minute.' });
      pkTickets.set(ticket, { challenge, rpId, exp: Date.now() + 120000 });
      return send(res, 200, { ticket, challenge, rpId });
    }
    if (p === '/api/passkeys/login/finish' && m === 'POST') {
      const ip = ipOf(req), fl = fails[ip] || { n: 0, t: 0 };
      if (Date.now() - fl.t > 600000) fl.n = 0;
      if (fl.n >= 8) return send(res, 429, { error: 'Too many attempts. Try again in 10 minutes.' });
      const b = await readBody(req), tk = pkTickets.get(String(b.ticket || '')); pkTickets.delete(String(b.ticket || ''));
      if (!tk || tk.exp < Date.now()) return send(res, 401, { error: 'That sign-in timed out. Please try again.' });
      const id = String(b.id || ''), u = db.users.find(x => (x.passkeys || []).some(k => k.id === id)), cred = u && u.passkeys.find(k => k.id === id);
      try {
        if (!cred) throw Object.assign(new Error('This passkey is not known here. Sign in with your password and add it under Account.'), { plain: true });
        if (cred.rp !== tk.rpId) throw Object.assign(new Error(`This passkey was made for ${cred.rp}. Open GoatMediaStackarr at that address to use it.`), { plain: true });
        const r = WA.verify(b, cred, { ...tk, apps: APP_HASHES }); cred.count = r.count; cred.used = Date.now();
      } catch (e) { fl.n++; fl.t = Date.now(); fails[ip] = fl; audit(u ? u.name : '?', 'Failed passkey sign-in', ip + ': ' + e.message); return send(res, 401, { error: e.plain ? e.message : 'That passkey did not work' }); }
      delete fails[ip]; save(); audit(u.name, 'Signed in', res.info.ip + ' (passkey' + (cred.name ? ': ' + cred.name : '') + ')');
      if (plexOnly() && u.role !== 'admin') return send(res, 403, { error: PLEX_ONLY_MSG, plexOnly: true });
      return login(res, u);
    }
    if (p === '/api/login/2fa' && m === 'POST') {
      const b = await readBody(req), tk = tickets.get(String(b.ticket || ''));
      if (!tk || tk.exp < Date.now()) return send(res, 401, { error: 'That sign-in timed out. Please start again.' });
      const u = userOf(tk.uid), f = fails2[tk.uid] || { n: 0, t: 0 };
      if (!u || !u.totp || !u.totp.on) return send(res, 401, { error: 'Please start again.' });
      if (Date.now() - f.t > 600000) f.n = 0;
      if (f.n >= 10) return send(res, 429, { error: 'Too many wrong codes. Try again in 10 minutes.' });
      const code = String(b.code || '').trim(), step = totp.verify(u.totp.secret, code, Date.now(), u.totp.last || 0);
      let ok = false;
      if (step) { u.totp.last = step; ok = true; }
      else { const i = (u.totp.recovery || []).indexOf(th(code.toLowerCase())); if (i >= 0) { u.totp.recovery.splice(i, 1); ok = true; audit(u.name, 'Used a recovery code', (u.totp.recovery.length) + ' left'); } }
      if (!ok) { f.n++; f.t = Date.now(); fails2[tk.uid] = f; if (++tk.n >= 5) tickets.delete(String(b.ticket)); audit(u.name, 'Wrong two-step code', res.info.ip); return send(res, 401, { error: 'That code is not right' }); }
      tickets.delete(String(b.ticket)); delete fails2[tk.uid]; save(); audit(u.name, 'Signed in', res.info.ip + ' (two-step)');
      return login(res, u);
    }
    // ---------- Invite links: someone with the link makes their own profile, with the settings the admin chose.
    const invm = p.match(/^\/api\/invite\/([\w-]{16,64})$/);
    if (invm && (m === 'GET' || m === 'POST')) {
      const ip = ipOf(req), fl = failsInv[ip] || { n: 0, t: 0 };
      if (Date.now() - fl.t > 600000) fl.n = 0;
      if (fl.n >= 20) return send(res, 429, { error: 'Too many attempts. Try again in 10 minutes.' });
      const hh = th(invm[1]), x = db.invites.find(l => same(l.hash, hh));
      const live = x && (!x.exp || x.exp > Date.now()) && (!x.max || (x.used || 0) < x.max);
      if (!live) { fl.n++; fl.t = Date.now(); failsInv[ip] = fl; return send(res, 404, { error: x ? 'This invite has expired or been used up. Ask for a new one.' : 'This invite link is not valid.' }); }
      if (m === 'GET') return send(res, 200, { plexOnly: plexOnly(), viaPlex: inviteViaPlex(x), label: x.label || '', by: x.by || '', server: db.settings.serverName || 'GoatMediaStackarr', kids: !!x.kids, exp: x.exp || 0, plex: !!(x.plex && x.plex.on), jellyfin: !!x.jellyfin });
      if (inviteViaPlex(x)) return send(res, 400, { error: 'This invite is for Plex accounts: use Join with Plex.' });
      const b = await readBody(req), name = cut(b.name, 40).trim();
      if (!name || !/^[\p{L}\p{N} ._-]+$/u.test(name)) return send(res, 400, { error: 'Pick a name (letters, numbers, spaces, dots and dashes).' });
      if ((b.password || '').length < 8) return send(res, 400, { error: 'Pick a password of 8+ characters' });
      if (db.users.some(u => u.name.trim().toLowerCase() === name.toLowerCase())) return send(res, 400, { error: 'That name is taken. Pick another.' });
      const u = mkUser(name, b.password, 'user'); inviteApply(u, x);
      if (b.email && require('./lib/smtp').ADDR.test(String(b.email).trim())) u.email = cut(b.email, 120).trim();
      if (x.plex && x.plex.on && !require('./lib/smtp').ADDR.test(String(b.plexEmail || '').trim())) return send(res, 400, { error: 'Enter the email (or the name) of your Plex account, so the libraries can be shared with it.' });
      u.invite = x.id; db.users.push(u); x.used = (x.used || 0) + 1; x.people = [...(x.people || []), name].slice(-50);
      // What comes with the invite: Plex libraries shared with their Plex account, a Jellyfin account, and a welcome page.
      const w = u.welcome = { at: Date.now(), note: x.welcome || '', by: x.by || '' };
      if (x.plex && x.plex.on) { const em = cut(String(b.plexEmail).trim(), 120); w.plex = { email: em };
        try { w.plex.libs = await plexShareInvite(em, x.plex.libs || []); w.plex.ok = true; u.plexName = u.plexName || em; } catch (e) { w.plex.error = e.message; } }
      if (x.jellyfin) { w.jellyfin = {}; try { await jellyfinMakeUser(name, b.password); w.jellyfin.ok = true; } catch (e) { w.jellyfin.error = e.message; } }
      save();
      if ((w.plex && w.plex.error) || (w.jellyfin && w.jellyfin.error)) feed('@admins', 'problem', 'Invite: something to finish by hand', `${name}: ${[w.plex && w.plex.error ? 'Plex sharing (' + w.plex.error + ')' : '', w.jellyfin && w.jellyfin.error ? 'Jellyfin account (' + w.jellyfin.error + ')' : ''].filter(Boolean).join(', ')}`, 'set:users');
      audit(name, 'Joined with an invite', (x.label || x.id) + ' · ' + res.info.ip);
      feed('@admins', 'user', 'New profile', `${name} joined with ${x.label ? 'the invite "' + x.label + '"' : 'an invite'}`, 'set:users');
      return login(res, u);
    }
    const pubm = p.match(/^\/api\/public\/([\w-]{20,64})$/);
    if (pubm && m === 'GET') {
      const ip = ipOf(req), fl = failsPub[ip] || { n: 0, t: 0 };
      if (Date.now() - fl.t > 600000) fl.n = 0;
      if (fl.n >= 30) return send(res, 429, { error: 'Too many attempts' });
      const hh = th(pubm[1]), x = db.statusLinks.find(l => same(l.hash, hh));
      if (!x) { fl.n++; fl.t = Date.now(); failsPub[ip] = fl; return send(res, 404, { error: 'This link is not valid' }); }
      const c = pubCache[hh]; if (c && Date.now() - c.t < 3000) return send(res, 200, c.d);
      const out = await statusData(x);
      pubCache[hh] = { t: Date.now(), d: out }; x.used = (x.used || 0) + 1; x.lastUsed = Date.now();
      return send(res, 200, out);
    }
    // Offline: the file itself, by the short-lived link the app was given (no sign-in, so the phone's downloader can fetch it).
    const offm = p.match(/^\/api\/offline\/file\/([a-f0-9]{48})$/);
    if (offm && m === 'GET') {
      const t = offTickets.get(offm[1]);
      if (!t || t.exp < Date.now()) return send(res, 404, { error: 'This download link has run out. Start it again in the app.' });
      const sv = db.services.find(x => x.id === t.sid); if (!sv) return send(res, 404, { error: 'Not found' });
      let src = await offlineSource(sv, t.key, t.q), x = await fetch(src.url, { headers: req.headers.range && t.q === 'orig' ? { Range: req.headers.range } : {} });
      if (!x.ok && src.fallback) { src = await src.fallback(); x = await fetch(src.url); }
      if (!x.ok && x.status !== 206) return send(res, 502, { error: `${sv.name} could not send that file (${x.status})` });
      const h = { 'Content-Type': x.headers.get('content-type') || 'video/mp4', 'Content-Disposition': `attachment; filename="${t.name.replace(/[^\w .()-]/g, '_')}.${src.ext}"`, 'Cache-Control': 'no-store' };
      for (const k of ['content-length', 'content-range', 'accept-ranges']) if (x.headers.get(k)) h[k] = x.headers.get(k);
      res.writeHead(x.status, h);
      const { Readable } = require('stream'); const rs = Readable.fromWeb(x.body);
      req.on('close', () => rs.destroy()); rs.on('error', () => res.destroy()); rs.pipe(res);
      return;
    }
    // The app's player: everything under a play link (see playUpstream).
    const plm = p.match(/^\/api\/play\/([a-f0-9]{48})\/([\w./:-]{1,300})$/);
    // The player closed or started again elsewhere: Plex or Jellyfin stops making that copy (it would go on for a while).
    if (plm && plm[2] === 'stop' && m === 'POST') {
      const t = playTickets.get(plm[1]); playTickets.delete(plm[1]);
      const sv = t && db.services.find(x => x.id === t.sid);
      if (sv) {
        const base = sv.url.replace(/\/+$/, '');
        const u = sv.type === 'plex' ? `${base}/video/:/transcode/universal/stop?session=${encodeURIComponent(t.session)}&X-Plex-Client-Identifier=goatmediastackarr-player-${t.session}&X-Plex-Token=${encodeURIComponent(sv.apiKey || '')}`
          : `${base}/Videos/ActiveEncodings?DeviceId=goatmediastackarr-player&PlaySessionId=${encodeURIComponent(t.session)}&api_key=${encodeURIComponent(sv.apiKey || '')}`;
        fetch(u, { method: sv.type === 'plex' ? 'GET' : 'DELETE', signal: AbortSignal.timeout(8000) }).catch(() => {});
      }
      return send(res, 200, {});
    }
    // A TV (Chromecast) fetches the stream from its own page: it may read it (the ticket in the link is the only key).
    if (plm) { res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type'); res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range'); }
    if (plm && m === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Max-Age': '600' }); return res.end(); }
    if (plm && (m === 'GET' || m === 'HEAD')) {
      const t = playTickets.get(plm[1]);
      if (!t || t.exp < Date.now() || plm[2].includes('..')) return send(res, 404, { error: 'This play link has run out. Start it again in the app.' });
      const was = t.last; t.last = Date.now();   // playing now (the server does not go to sleep)
      // Screen time: the app's player counts too (gaps of more than two minutes are pauses).
      { const pu0 = userOf(t.uid); if (pu0 && was && t.last - was < 120000) watchAdd(pu0.id, t.last - was); }
      { const pu = userOf(t.uid); if (pu && pu.screen && pu.role !== 'admin') { if (was && t.last - was < 120000) { screenAdd(pu.id, t.last - was); screenWarn(pu); }
        if (screenOver(pu)) return send(res, 403, { error: screenMsg(pu), screen: true }); } }
      const sv = db.services.find(x => x.id === t.sid); if (!sv) return send(res, 404, { error: 'Not found' });
      const x = await fetch(playUpstream(sv, t, plm[2], new URL(req.url, 'http://x').search.slice(1)), { headers: { Accept: '*/*', ...(req.headers.range ? { Range: req.headers.range } : {}) }, signal: AbortSignal.timeout(60000) }).catch(() => null);
      if (!x || (!x.ok && x.status !== 206)) return send(res, 502, { error: `${sv.name} could not play that (${x ? x.status : 'no answer'})` });
      const ct = x.headers.get('content-type') || '';
      if (/mpegurl|m3u8/i.test(ct) || plm[2].endsWith('.m3u8')) {
        const body = playRewrite(await x.text(), sv, t, `/api/play/${plm[1]}/`);
        res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' }); return res.end(body);
      }
      const h = { 'Content-Type': ct || 'video/mp2t', 'Cache-Control': 'no-store' };
      for (const k of ['content-length', 'content-range', 'accept-ranges']) if (x.headers.get(k)) h[k] = x.headers.get(k);
      res.writeHead(x.status, h);
      if (m === 'HEAD') return res.end();
      const { Readable } = require('stream'); const rs = Readable.fromWeb(x.body);
      req.on('close', () => rs.destroy()); rs.on('error', () => res.destroy()); rs.pipe(res);
      return;
    }
    if (p === '/api/logout') { sessions.delete(th(token)); saveSess(); return send(res, 200, {}, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' }); }
    if (!me) return send(res, 401, { error: 'Sign in first' });
    // Two-step sign-in is required and not set up yet: only setting it up (and signing out) works until it is.
    if (need2fa(me) && !['/api/2fa/start', '/api/2fa/enable', '/api/changelog'].includes(p)) return send(res, 403, { error: 'Set up two-step sign-in first. It is required for your profile.', need2fa: true });
    // The PIN: 4 digits asked for whenever the web page or the app is opened on a device that is already signed in
    // (it does not replace the password, which is still needed to sign in). Wrong 5 times on one device and that
    // device is signed out, so it cannot be guessed. Changing or removing it takes the PIN now or the password (or
    // having just signed in on that device, for a forgotten PIN: "Forgot your PIN? Sign out", sign in, set a new one).
    if (p.startsWith('/api/pin')) {
      const okPin = v => /^\d{4}$/.test(String(v || '')), isPin = v => !!me.pin && same(hash(String(v || ''), me.pin.salt), me.pin.hash);
      // Just signed in (with the password, a passkey or Plex) on this device: that is proof enough, for a forgotten PIN.
      const proof = v => isPin(v) || (!!v && same(hash(String(v), me.salt), me.hash)) || Date.now() - (sess.at || 0) < (+process.env.PIN_FRESH_MS || 15 * 60e3);
      if (p === '/api/pin/check' && m === 'POST') {
        const b = await readBody(req); if (!me.pin) return send(res, 200, { ok: true });
        if (isPin(b.pin)) { sess.pinBad = 0; saveSess(); return send(res, 200, { ok: true }); }
        sess.pinBad = (sess.pinBad || 0) + 1;
        if (sess.pinBad >= 5) { sessions.delete(th(token)); saveSess(); audit(me.name, 'Signed out after 5 wrong PINs', ''); return send(res, 401, { error: 'Wrong PIN 5 times, so you were signed out. Sign in with your password.', out: true }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' }); }
        saveSess(); return send(res, 400, { error: `Wrong PIN. ${5 - sess.pinBad} ${5 - sess.pinBad === 1 ? 'try' : 'tries'} left.`, left: 5 - sess.pinBad });
      }
      if (p === '/api/pin' && m === 'POST') {
        const b = await readBody(req);
        if (!okPin(b.pin)) return send(res, 400, { error: 'The PIN is 4 digits' });
        if (DEMO) return send(res, 403, { error: 'This is turned off in the demo' });
        if (me.pin && !proof(b.current)) return send(res, 400, { error: 'Your current PIN or password is wrong' });
        const had = !!me.pin, sl = crypto.randomBytes(8).toString('hex'); me.pin = { salt: sl, hash: hash(String(b.pin), sl) }; save();
        audit(me.name, had ? 'Changed their PIN' : 'Set a PIN', ''); return send(res, 200, { pin: true });
      }
      if (p === '/api/pin' && m === 'DELETE') {
        const b = await readBody(req); if (!me.pin) return send(res, 200, { pin: false });
        if (!proof(b.current)) return send(res, 400, { error: 'Your current PIN or password is wrong' });
        me.pin = undefined; save(); audit(me.name, 'Turned off their PIN', ''); return send(res, 200, { pin: false });
      }
      return send(res, 404, { error: 'Not found' });
    }
    if (DEMO && m !== 'GET' && /^\/api\/(bots|users|password|2fa|backups?|stack\/backups|restore|alerts|statuslinks|signin|services|weekly|throttle|me\/notify|me\/email|me\/weekly|me\/readymail|me\/avatar|plexsettings|listsettings)/.test(p)) return send(res, 403, { error: 'This is turned off in the demo' });

    if (p === '/api/2fa/start' && m === 'POST') {
      if (me.totp && me.totp.on) return send(res, 400, { error: 'Two-step sign-in is already on' });
      const secret = totp.newSecret(); pending2fa.set(me.id, { secret, exp: Date.now() + 600000 });
      return send(res, 200, { secret, uri: totp.uri(secret, me.name) });
    }
    if (p === '/api/2fa/enable' && m === 'POST') {
      const b = await readBody(req), pe = pending2fa.get(me.id);
      if (!pe || pe.exp < Date.now()) return send(res, 400, { error: 'Please start again' });
      const step = totp.verify(pe.secret, b.code); if (!step) return send(res, 400, { error: 'That code is not right. Check the time on your phone and try again.' });
      const codes = totp.recoveryCodes(); me.totp = { on: true, secret: pe.secret, last: step, recovery: codes.map(c => th(c)) }; pending2fa.delete(me.id);
      save(); audit(me.name, 'Turned on two-step sign-in', ''); return send(res, 200, { recovery: codes });
    }
    if (p === '/api/2fa/disable' && m === 'POST') {
      const b = await readBody(req);
      if (!me.totp || !me.totp.on) return send(res, 400, { error: 'Two-step sign-in is not on' });
      if (tfaRequired(me)) return send(res, 400, { error: 'Two-step sign-in is required for your profile, so it cannot be turned off. An admin can change that under Users.' });
      if (hash(b.password || '', me.salt) !== me.hash) return send(res, 400, { error: 'Your password is wrong' });
      const code = String(b.code || '').trim(), ok = totp.verify(me.totp.secret, code, Date.now(), 0) || (me.totp.recovery || []).includes(th(code.toLowerCase()));
      if (!ok) return send(res, 400, { error: 'That code is not right' });
      me.totp = undefined; save(); audit(me.name, 'Turned off two-step sign-in', ''); return send(res, 200, {});
    }
    // Linking Telegram or Discord to this profile: a short code to send to the bot.
    // Your passkeys: add one (the browser makes it), see them, remove one.
    if (p === '/api/passkeys' && m === 'GET') return send(res, 200, (me.passkeys || []).map(k => ({ id: k.id, name: k.name, rp: k.rp, at: k.at, used: k.used || 0, here: k.rp === rpOf(req) })));
    if (p === '/api/passkeys/register/start' && m === 'POST') {
      const rpId = rpOf(req), challenge = WA.b64u(crypto.randomBytes(32)), ticket = crypto.randomBytes(16).toString('hex');
      pkTickets.set(ticket, { challenge, rpId, uid: me.id, exp: Date.now() + 180000 });
      return send(res, 200, { ticket, challenge, rp: { id: rpId, name: 'GoatMediaStackarr' }, user: { id: WA.b64u(Buffer.from(me.id)), name: me.name, displayName: me.name },
        exclude: (me.passkeys || []).filter(k => k.rp === rpId).map(k => k.id) });
    }
    if (p === '/api/passkeys/register/finish' && m === 'POST') {
      const b = await readBody(req), tk = pkTickets.get(String(b.ticket || '')); pkTickets.delete(String(b.ticket || ''));
      if (!tk || tk.exp < Date.now() || tk.uid !== me.id) return send(res, 400, { error: 'That took too long. Please try again.' });
      const id = String(b.id || ''); if (!/^[\w-]{16,400}$/.test(id)) return send(res, 400, { error: 'The passkey has no proper id' });
      if (db.users.some(x => (x.passkeys || []).some(k => k.id === id))) return send(res, 400, { error: 'That passkey is already added' });
      let k; try { k = WA.register(b, { ...tk, apps: APP_HASHES }); } catch (e) { return send(res, 400, { error: e.plain ? e.message : 'The passkey could not be added' }); }
      if ((me.passkeys || []).length >= 10) return send(res, 400, { error: 'Ten passkeys is the most. Remove one first.' });
      const name = cut(String(b.name || '').trim(), 40) || 'Passkey ' + ((me.passkeys || []).length + 1);
      (me.passkeys = me.passkeys || []).push({ id, ...k, rp: tk.rpId, name, at: Date.now() }); save(); audit(me.name, 'Added a passkey', name + ' (' + tk.rpId + ')');
      return send(res, 200, { id, name });
    }
    const pkDel = m === 'DELETE' && p.match(/^\/api\/passkeys\/([\w-]{16,400})$/);
    if (pkDel) { const r0 = pkDel;
      const i = (me.passkeys || []).findIndex(k => k.id === r0[1]); if (i < 0) return send(res, 404, { error: 'Not found' });
      const [k] = me.passkeys.splice(i, 1); save(); audit(me.name, 'Removed a passkey', k.name); return send(res, 200, {});
    }
    // ---------- Your Trakt and Letterboxd.
    if (p === '/api/me/sync' && m === 'GET') {
      const t = me.trakt || {}, l = me.letterboxd || {};
      return send(res, 200, { trakt: { can: !!(traktApp().id && traktApp().secret), connected: !!t.token, name: t.name || '', last: t.last || 0, error: t.error || '', counts: t.counts || null, histSent: t.histSent || 0, opts: { watchlist: (t.opts || {}).watchlist !== false, history: (t.opts || {}).history !== false } },
        letterboxd: { user: l.user || '', last: l.last || 0, error: l.error || '', count: l.count || 0, added: l.added || 0 },
        refract: (rf => ({ connected: !!rf.key, name: rf.name || '', last: rf.last || 0, error: rf.error || '', got: rf.got || 0, sent: rf.sent || 0, opts: { history: (rf.opts || {}).history !== false, send: (rf.opts || {}).send !== false } }))(me.refract || {}),
        anilist: (al => ({ can: !!aniApp(), url: aniApp() ? ANI.authUrl(aniApp()) : '', connected: !!al.token, name: al.name || '', last: al.last || 0, error: al.error || '', sent: al.sent || 0, planned: al.planned || 0, opts: { send: (al.opts || {}).send !== false, plan: (al.opts || {}).plan !== false } }))(me.anilist || {}),
        auto: !!(db.settings.watchlist || {}).auto });
    }
    if (p === '/api/me/sync' && m === 'PUT') {
      const b = await readBody(req);
      if (b.trakt && me.trakt) { me.trakt.opts = { watchlist: b.trakt.watchlist !== false, history: b.trakt.history !== false }; }
      // Refract: a personal key (checked with Refract first), or '' to disconnect; and what to sync.
      if (typeof b.refract === 'string') {
        const key = b.refract.trim();
        if (!key) { if (me.refract) audit(me.name, 'Disconnected Refract', ''); delete me.refract; }
        else {
          if (!REFRACT.KEY_RE.test(key)) return send(res, 400, { error: 'A Refract personal key starts with rfk_ (Refract → Settings → Developers → Personal keys).' });
          let who; try { who = await REFRACT.create(key).me(); } catch (e) { return send(res, 400, { error: e.message }); }
          if (!who) return send(res, 400, { error: 'Refract did not know that key' });
          me.refract = { key, name: cut(String(who.username || who.name || who.display_name || ''), 60), opts: { history: true, send: true } };
          audit(me.name, 'Connected Refract', me.refract.name);
        }
      }
      // AniList: the token AniList showed after allowing the app, or '' to disconnect; and what to sync.
      if (typeof b.anilist === 'string') {
        const tk = b.anilist.trim().replace(/^.*access_token=/, '').replace(/&.*$/, '');
        if (!tk) { if (me.anilist) audit(me.name, 'Disconnected AniList', ''); delete me.anilist; }
        else {
          if (!/^[\w.\-]{20,3000}$/.test(tk)) return send(res, 400, { error: 'Paste the whole token AniList showed (a long line of letters and numbers).' });
          let who; try { who = await ANI.create(tk).me(); } catch (e) { return send(res, 400, { error: e.message }); }
          if (!who || !who.id) return send(res, 400, { error: 'AniList did not know that token' });
          me.anilist = { token: tk, id: +who.id, name: cut(String(who.name || ''), 60), opts: { send: true, plan: true } }; audit(me.name, 'Connected AniList', me.anilist.name);
        }
      }
      if (b.anilistOpts && me.anilist) me.anilist.opts = { send: b.anilistOpts.send !== false, plan: b.anilistOpts.plan !== false };
      if (b.refractOpts && me.refract) me.refract.opts = { history: b.refractOpts.history !== false, send: b.refractOpts.send !== false };
      if (b.letterboxd !== undefined) { const nm = String(b.letterboxd || '').trim().replace(/^https?:\/\/(www\.)?letterboxd\.com\//i, '').replace(/\/.*$/, '');
        if (nm && !/^[\w-]{2,40}$/.test(nm)) return send(res, 400, { error: 'That does not look like a Letterboxd name' });
        me.letterboxd = nm ? { ...(me.letterboxd && me.letterboxd.user === nm ? me.letterboxd : {}), user: nm } : undefined; }
      save(); if (b.letterboxd || (typeof b.refract === 'string' && b.refract.trim()) || (typeof b.anilist === 'string' && b.anilist.trim())) syncAll(me).catch(() => {});
      return send(res, 200, {});
    }
    if (p === '/api/me/sync/trakt/start' && m === 'POST') {
      const app = traktApp(); if (!app.id || !app.secret) return send(res, 400, { error: 'An admin has to add a Trakt app first (Settings, Lists: client ID and secret).' });
      const r = await fetch(TRAKT() + '/oauth/device/code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: app.id }), signal: AbortSignal.timeout(15000) });
      if (!r.ok) return send(res, 502, { error: 'Trakt answered ' + r.status });
      const d = await r.json(); traktPending.set(me.id, { code: d.device_code, exp: Date.now() + (+d.expires_in || 600) * 1000 });
      return send(res, 200, { code: d.user_code, url: d.verification_url, interval: +d.interval || 5, expires: +d.expires_in || 600 });
    }
    if (p === '/api/me/sync/trakt/poll' && m === 'POST') {
      const pd = traktPending.get(me.id), app = traktApp(); if (!pd || pd.exp < Date.now()) return send(res, 200, { state: 'expired' });
      const r = await fetch(TRAKT() + '/oauth/device/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: pd.code, client_id: app.id, client_secret: app.secret }), signal: AbortSignal.timeout(15000) });
      if (r.status === 400 || r.status === 429) return send(res, 200, { state: 'waiting' });
      if (r.status === 418) { traktPending.delete(me.id); return send(res, 200, { state: 'denied' }); }
      if (!r.ok) { if ([404, 409, 410].includes(r.status)) traktPending.delete(me.id); return send(res, 200, { state: r.status === 410 ? 'expired' : 'waiting' }); }
      const d = await r.json(); traktPending.delete(me.id);
      me.trakt = { token: d.access_token, refresh: d.refresh_token, exp: Date.now() + (+d.expires_in || 7776000) * 1000, opts: { watchlist: true, history: true } };
      try { const who = await traktCall(me, 'GET', '/users/settings'); me.trakt.name = (((who || {}).user) || {}).username || ''; } catch {}
      save(); audit(me.name, 'Connected Trakt', me.trakt.name || ''); syncAll(me).catch(() => {});
      return send(res, 200, { state: 'ok', name: me.trakt.name });
    }
    if (p === '/api/me/sync/trakt' && m === 'DELETE') { delete me.trakt; traktPending.delete(me.id); save(); return send(res, 200, {}); }
    if (p === '/api/me/sync/now' && m === 'POST') { try { await syncAll(me); } catch {} const t = me.trakt || {}, l = me.letterboxd || {}; return send(res, 200, { trakt: t.error || '', letterboxd: l.error || '', refract: (me.refract || {}).error || '', anilist: (me.anilist || {}).error || '' }); }
    // The welcome page after joining with an invite: what was set up for them and how to start.
    if (p === '/api/welcome' && m === 'GET') {
      const w = me.welcome; if (!w) return send(res, 200, { show: false });
      const has = t => db.services.find(x => x.type === t && svcOk(me, x));
      return send(res, 200, { show: true, note: w.note || '', by: w.by || '', server: db.settings.serverName || 'GoatMediaStackarr',
        plex: w.plex ? { ok: !!w.plex.ok, email: w.plex.email, error: w.plex.error ? 'Your Plex invite has not gone out yet; ' + (w.by || 'the admin') + ' will send it.' : '' } : has('plex') ? { ok: true, email: '', error: '' } : null,
        jellyfin: w.jellyfin ? { ok: !!w.jellyfin.ok, url: (has('jellyfin') || {}).url || '', error: w.jellyfin.error ? 'Your Jellyfin account is not ready yet; ' + (w.by || 'the admin') + ' will make it.' : '' } : null,
        requests: !!has('seerr') && (me.perms || {}).request !== false, apk: 'https://github.com/bdlnaredi/goatmediastackarr/releases/latest/download/goatmediastackarr.apk', kids: !!me.kids });
    }
    if (p === '/api/welcome' && m === 'DELETE') { delete me.welcome; save(); return send(res, 200, {}); }
    if (p === '/api/me/chats' && m === 'GET') { const st = bots.state(); return send(res, 200, { telegram: !!(me.chats || {}).telegram, discord: !!(me.chats || {}).discord, bots: { telegram: st.telegram.on ? ((db.settings.bots || {}).telegram || {}).name || 'on' : '', discord: st.discord.on ? ((db.settings.bots || {}).discord || {}).name || 'on' : '' } }); }
    if (p === '/api/me/chats/code' && m === 'POST') {
      for (const [k, v] of chatCodes) if (v.exp < Date.now() || v.uid === me.id) chatCodes.delete(k);
      const code = crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6); chatCodes.set(code, { uid: me.id, exp: Date.now() + 15 * 60000 });
      return send(res, 200, { code, minutes: 15 });
    }
    { const cm = p.match(/^\/api\/me\/chats\/(telegram|discord)$/); if (cm && m === 'DELETE') { if (me.chats) delete me.chats[cm[1]]; save(); audit(me.name, 'Unlinked a chat', cm[1]); return send(res, 200, {}); } }
    // The app's player: the sound languages to start with (first that the video has), and subtitles.
    if (p === '/api/me/langs' && m === 'GET') return send(res, 200, { audio: me.audioLangs || [], subs: me.subLang || '', all: Object.entries(PLAY_LANGS).map(([code, v]) => ({ code, name: v[0] })) });
    if (p === '/api/me/langs' && m === 'PUT') {
      const b = await readBody(req);
      me.audioLangs = [...new Set((Array.isArray(b.audio) ? b.audio : []).map(String).filter(c => PLAY_LANGS[c]))].slice(0, 3);
      if (!me.audioLangs.length) delete me.audioLangs;
      me.subLang = PLAY_LANGS[b.subs] ? b.subs : undefined; save();
      return send(res, 200, { audio: me.audioLangs || [], subs: me.subLang || '' });
    }
    if (p === '/api/me/quiet' && m === 'PUT') { me.quiet = quietClean(await readBody(req)); save(); return send(res, 200, { quiet: me.quiet, now: quietNow(me.quiet) }); }
    if (p === '/api/me/readymail' && m === 'PUT') { me.readyMail = !!(await readBody(req)).on || undefined; save(); return send(res, 200, { readyMail: !!me.readyMail }); }
    if (p === '/api/me/weekly' && m === 'PUT') { me.noWeekly = !(await readBody(req)).on || undefined; save(); return send(res, 200, { weekly: !me.noWeekly }); }
    if (p === '/api/me/weekly' && m === 'GET') {
      const n = await newsData(), pz = newsFor(me, n);
      return send(res, 200, { on: !me.noWeekly, everyone: !!(db.settings.weekly || {}).everyone, email: me.email || '', text: personalText(me, pz), html: personalHtml(me, pz, baseUrl()) });
    }
    if (p === '/api/me/email' && m === 'PUT') {
      const b = await readBody(req), e = cut(b.email, 120).trim();
      if (hash(b.password || '', me.salt) !== me.hash) return send(res, 400, { error: 'Your current password is wrong' });
      if (e && !require('./lib/smtp').ADDR.test(e)) return send(res, 400, { error: 'Enter a valid email address' });
      if (e && db.users.some(u => u.id !== me.id && u.email && u.email.toLowerCase() === e.toLowerCase())) return send(res, 400, { error: 'That email is already used by another profile' });
      me.email = e; delete me.reset; save(); audit(me.name, e ? 'Set a recovery email' : 'Removed the recovery email', ''); return send(res, 200, { email: me.email });
    }
    if (p === '/api/password' && m === 'POST') {
      const b = await readBody(req);
      if (hash(b.old || '', me.salt) !== me.hash) return send(res, 400, { error: 'Your current password is wrong' });
      if ((b.new || '').length < 8) return send(res, 400, { error: 'New password must be 8+ characters' });
      me.salt = uid(); me.hash = hash(b.new, me.salt); delete me.reset; save();
      for (const [k, v] of sessions) if (v.uid === me.id && k !== th(token)) sessions.delete(k);
      saveSess();
      return send(res, 200, {});
    }
    if (me.role === 'admin' && !process.env.PUBLIC_URL && !db.settings.publicUrl && !DEMO && req.headers.host) {
      const host = (TRUST && req.headers['x-forwarded-host']) || req.headers.host; db.settings.publicUrl = (res.secure ? 'https://' : 'http://') + String(host).split(',')[0].trim(); save(); goatLinks();
    }
    const allowed = s => svcOk(me, s);
    // Anything that changes things (adding, removing, monitoring, requesting) makes the kept lists be fetched fresh next time.
    if (m !== 'GET' && p.startsWith('/api/')) { swrDrop('lib:'); swrDrop('look:'); swrDrop('seerr:'); if (p.startsWith('/api/services')) libIdx.t = 0; }
    // Kids profiles only watch: no adding, controlling, removing or requesting, whatever their other permissions say.
    const can = k => me.role === 'admin' || (!me.kids && (!me.perms || me.perms[k] !== false));
    const deny = (k, what) => can(k) ? false : (send(res, 403, { error: `Your profile cannot ${what}.` }), true);
    // Kids profiles: only what is already here and rated for their age; no finding new things.
    const kidCard = (idx, c) => !me.kids || !!(c && idx && (e => e && kidsOk(me, e.cert))(idx[c.type === 'tv' ? 'tv' : 'movie'].get(+c.id)));
    if (me.kids && (p === '/api/search' || p === '/api/discover' || p === '/api/seerr/search' || p === '/api/upcoming' || p.startsWith('/api/watchlist') && m !== 'GET')) return send(res, 403, { error: 'Not on a kids profile.' });
    if (p === '/api/live' && m === 'GET') {
      if (liveClients.size >= 60) return send(res, 503, { error: 'Too many open live views' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 3000\n\n');
      const c = { res, uid: me.id, th: th(token), sent: false };
      req.on('close', () => liveStop(c)); liveAdd(c);
      return;
    }
    if (p === '/api/uptime' && m === 'GET') {
      const o = {}; for (const s of db.services.filter(allowed)) o[s.id] = { bars: uptBars(s.id), pct: uptPct(s.id) };
      return send(res, 200, o);
    }
    if (p === '/api/services' && m === 'GET') return send(res, 200, db.services.filter(allowed).map(pubSvc));
    let r;
    if ((r = p.match(/^\/api\/status\/(\w+)$/))) {
      const s = db.services.find(x => x.id === r[1]);
      if (!s || !allowed(s)) return send(res, 404, { error: 'Not found' });
      return send(res, 200, { ok: await test(s).catch(() => false) });
    }

    const arr = s => s && allowed(s) && ['sonarr', 'radarr'].includes(s.type) ? s : null;
    const call = async (s, path, opt = {}) => {
      const r = await fetch(s.url.replace(/\/+$/, '') + path, { signal: AbortSignal.timeout(20000), ...opt,
        headers: { 'X-Api-Key': s.apiKey, 'Content-Type': 'application/json' } });
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error((Array.isArray(d) && d[0] && d[0].errorMessage) || (d && d.message) || 'Request failed (' + r.status + ')');
      return d;
    };
    // Adds a ruTorrent or Deluge (added under Settings, Apps) to Sonarr, Radarr and Lidarr as a download client, from each
    // app's own template so the field names match its version. Each app tests the connection itself before saving.
    if ((r = p.match(/^\/api\/clients\/(\w+)\/arr$/)) && m === 'POST') {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      const c = db.services.find(x => x.id === r[1] && tclients.TYPES.includes(x.type)); if (!c) return send(res, 404, { error: 'Not found' });
      const impl = { deluge: 'Deluge', transmission: 'Transmission' }[c.type] || 'RTorrent', label = `${{ deluge: 'Deluge', transmission: 'Transmission' }[c.type] || 'ruTorrent'} (${c.name})`;
      let u; try { u = new URL(c.url); } catch { return send(res, 400, { error: 'The address is not valid' }); }
      let urlBase = u.pathname.replace(/^\/+|\/+$/g, '');
      if (c.type === 'transmission') urlBase = urlBase.replace(/\/?rpc$/, '') || 'transmission';
      if (c.type === 'rutorrent') { try { urlBase = new URL(await tclients.clientFor(c).endpoint()).pathname.replace(/^\/+/, ''); } catch (e) { return send(res, 400, { error: e.message }); } }
      const values = { host: u.hostname, port: +u.port || (u.protocol === 'https:' ? 443 : 80), useSsl: u.protocol === 'https:', urlBase, username: c.user || '', password: c.pass || '' };
      const out = [];
      for (const a of db.services.filter(x => ['sonarr', 'radarr', 'lidarr'].includes(x.type))) {
        const v = a.type === 'lidarr' ? 'v1' : 'v3';
        try {
          const have = await call(a, `/api/${v}/downloadclient`);
          if (have.some(x => x.name === label)) { out.push({ app: a.name, result: 'already there' }); continue; }
          const t = ((await call(a, `/api/${v}/downloadclient/schema`)) || []).find(x => x.implementation === impl);
          if (!t) { out.push({ app: a.name, result: `${a.name} has no ${impl} client` }); continue; }
          for (const f of t.fields || []) if (f.name in values) f.value = values[f.name];
          Object.assign(t, { name: label, enable: true, protocol: 'torrent', priority: 1 });
          await call(a, `/api/${v}/downloadclient`, { method: 'POST', body: JSON.stringify(t) });
          out.push({ app: a.name, result: 'added' });
        } catch (e) { out.push({ app: a.name, result: 'failed: ' + cut(e.message, 160) }); }
      }
      if (!out.length) return send(res, 400, { error: 'Add Sonarr, Radarr or Lidarr first.' });
      audit(me.name, 'Added a download client to the apps', label);
      return send(res, 200, { results: out });
    }
    if (p === '/api/search' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, s = arr(db.services.find(x => x.id === q.get('sid')));
      if (!s) return send(res, 404, { error: 'Pick a Sonarr or Radarr service' });
      const look = (s.type === 'sonarr' ? '/api/v3/series/lookup?term=' : '/api/v3/movie/lookup?term=') + encodeURIComponent(q.get('term') || '');
      // The same words are not looked up again for ten minutes; folders and quality profiles hardly change.
      const [found, folders, profiles] = await Promise.all([swr('look:' + s.id + ':' + String(q.get('term') || '').trim().toLowerCase(), 600000, 600000, () => call(s, look)),
        swr('folders:' + s.id, 600000, 24 * 3600e3, () => call(s, '/api/v3/rootfolder')), swr('profiles:' + s.id, 600000, 24 * 3600e3, () => call(s, '/api/v3/qualityprofile'))]);
      const results = found.slice(0, 12).map(x => ({ title: x.title, year: x.year, overview: x.overview, added: !!x.id,
        poster: x.remotePoster || ((x.images || []).find(i => i.coverType === 'poster') || {}).remoteUrl, raw: x }));
      return send(res, 200, { results, kind: s.type, folders: folders.map(f => ({ path: f.path, free: f.freeSpace || 0 })), profiles: profiles.map(f => ({ id: f.id, name: f.name })) });
    }
    if (p === '/api/add' && m === 'POST') {
      if (deny('add', 'add shows or movies')) return;
      const b = await readBody(req), s = arr(db.services.find(x => x.id === b.sid));
      if (!s || !b.item) return send(res, 404, { error: 'Not found' });
      // What to watch for (TV: which episodes; movies: on or off), when a movie counts as out, the show's type and season
      // folders, and whether to search now. Left out, they are what they always were: everything, released, search now.
      const search = b.search !== false, MON = ['all', 'future', 'missing', 'existing', 'firstSeason', 'latestSeason', 'pilot', 'none'];
      const tvMon = MON.includes(b.monitor) ? b.monitor : b.monitor === 'lastSeason' ? 'latestSeason' : 'all', mvMon = b.monitor === false || b.monitor === 'none' || b.monitor === '0' ? false : true;
      const base = { ...b.item, rootFolderPath: b.rootFolderPath, qualityProfileId: +b.qualityProfileId, monitored: s.type === 'sonarr' ? tvMon !== 'none' : mvMon };
      const body = s.type === 'sonarr' ? { ...base, seasonFolder: b.seasonFolder !== false, seriesType: ['standard', 'daily', 'anime'].includes(b.seriesType) ? b.seriesType : (b.item.seriesType || 'standard'),
          addOptions: { monitor: tvMon, searchForMissingEpisodes: search && tvMon !== 'none', searchForCutoffUnmetEpisodes: false } }
        : { ...base, minimumAvailability: ['announced', 'inCinemas', 'released'].includes(b.minAvail) ? b.minAvail : 'released', addOptions: { searchForMovie: search && mvMon, monitor: mvMon ? 'movieOnly' : 'none' } };
      const made = await call(s, '/api/v3/' + (s.type === 'sonarr' ? 'series' : 'movie'), { method: 'POST', body: JSON.stringify(body) });
      // In the index at once, so opening it again goes to its library page.
      if (made && made.id && +made.tmdbId > 0 && libIdx.v) { const k = s.type === 'sonarr' ? 'tv' : 'movie';
        libIdx.v[k].set(+made.tmdbId, { size: 0, sid: s.id, id: made.id, cert: String(made.certification || ''), added: made.added || '' });
        if (k === 'tv' && +made.tvdbId > 0) libIdx.v.tvdb.set(+made.tvdbId, { size: 0, sid: s.id, id: made.id, tmdb: +made.tmdbId }); }
      return send(res, 200, made && made.id ? { sid: s.id, id: made.id } : {});
    }
    // SABnzbd's pages also take NZBGet, and Jellyfin's take Emby (they answer the same way here).
    const svcOf = (id, t) => { const s = db.services.find(x => x.id === id); return s && allowed(s) && (s.type === t || (t === 'sabnzbd' && s.type === 'nzbget') || (t === 'jellyfin' && s.type === 'emby')) ? s : null; };
    const addOpts = b => ({ ...(b.category ? { category: cut(b.category) } : {}),
      ...(b.savepath && me.role === 'admin' && !/[\r\n]/.test(b.savepath) ? { savepath: cut(b.savepath, 500) } : {}), ...(b.paused ? { paused: 'true', stopped: 'true' } : {}) });
    const hs = v => { const a = Array.isArray(v) ? v : [v]; return a.length && a.length <= 500 && a.every(x => /^[0-9a-f]{40}([0-9a-f]{24})?$/i.test(x)) ? a.join('|') : null; };
    const adminOnly = () => me.role === 'admin' ? false : (send(res, 403, { error: 'Admins only' }), true);
    // The Stack page while the container starts: each step of the start order, and what each app is doing
    // (waiting for the apps before it, starting, or ready).
    if (p === '/api/goat/after-update' && m === 'GET') { if (adminOnly()) return;
        const u = db.lastUpdate, packs = GOAT_MANAGED ? ((await goatControl({ cmd: 'pack-state' }).catch(() => null)) || {}).packs || [] : [];
        const held = packs.filter(x => x.held);
        if (!u || (Date.now() - u.at > 3 * 86400e3 && !held.length)) return send(res, 200, { update: null, held });
        const pk = k => packs.find(x => x.app === k);
        const broken = (u.broken || []).map(id => db.services.find(x => x.id === id)).filter(Boolean).map(x => ({ id: x.id, name: x.name, engine: x.managed || '', ok: !!(health[x.id] || {}).ok, pack: x.managed && pk(x.managed) || null }));
        return send(res, 200, { update: { at: u.at, from: u.from, to: u.to, apps: u.apps || [], checked: u.checked || 0, due: u.checked ? 0 : Math.max(0, u.at + AFTER_MS - Date.now()) }, broken, held,
          image: u.from && u.from !== u.to ? { now: `${IMAGE_REPO}:${u.to}`, before: `${IMAGE_REPO}:${u.from}` } : null });
      }
    // "Can my friends reach it?": the outside addresses, opened the way a friend's phone would (through the VPN when
    // it is on, so the check really comes from outside), and Plex's own Remote Access.
    if (p === '/api/goat/reach' && m === 'POST') { if (adminOnly()) return;
      if (DEMO) return send(res, 200, { viaVpn: true, rows: [
        { name: 'GoatMediaStackarr (this page)', kind: 'goat', url: 'https://media.example.com', ok: true, ms: 182, problem: '' },
        { name: 'Seerr', kind: 'seerr', url: 'https://requests.example.com', ok: true, ms: 240, problem: '' },
        { name: 'Jellyfin', kind: 'jellyfin', url: 'https://jellyfin.example.com', ok: false, status: 502, problem: require('./lib/reach').explain({ status: 502 }) },
        { name: 'Plex Remote Access', kind: 'plex-remote', ok: true, publicAddress: '49.36.x.x', publicPort: '32400', problem: '' }] });
      const reach = require('./lib/reach'), o = (db.settings || {}).outside || {}, vpn = !!GOAT_MANAGED && vpnUp();
      const viaVpn = async (url, init) => {
        const r = await directFetch(SITEFETCH + '/fetch', { method: 'POST', signal: init.signal, headers: { 'X-Goat-Url': url, 'X-Goat-Method': 'GET', 'X-Goat-Headers': Buffer.from(JSON.stringify(init.headers || {})).toString('base64') } });
        if (r.status !== 200) throw Object.assign(new Error('vpn'), { cause: { code: (await r.text()).slice(0, 60) } });
        let h = {}; try { h = JSON.parse(Buffer.from(r.headers.get('x-goat-headers') || '', 'base64').toString()); } catch {}
        delete h['set-cookie']; const st = +r.headers.get('x-goat-status') || 502;
        return new Response([204, 304].includes(st) ? null : r.body, { status: st, headers: h });
      };
      const list = [baseUrl() && ['goat', 'GoatMediaStackarr (this page)', baseUrl()], ...Object.entries(o).filter(([, v]) => v).map(([k, v]) => [k, (db.services.find(x => x.type === k || x.managed === k) || {}).name || k, v])].filter(Boolean);
      const rows = await Promise.all(list.map(async ([k, name, url]) => ({ name, ...(await reach.check(url, k, vpn ? { fetch: viaVpn, viaVpn: true } : {})) })));
      const px = db.services.find(x => x.type === 'plex' && x.url && x.apiKey);
      if (px) rows.push({ name: 'Plex Remote Access', ...(await reach.plexRemote(path2 => plexGet(px, path2))) });
      return send(res, 200, { rows, viaVpn: !!vpn, publicUrl: baseUrl() });
    }
    // Watch time per profile: the last 14 days, from what played on Plex, Jellyfin, Emby and the app's own player.
    if (p === '/api/watchtime' && m === 'GET') { if (adminOnly()) return;
      const days = watchDays(14), people = db.users.map(u => ({ id: u.id, name: u.name, kids: !!u.kids, limit: u.screen ? ST.today(u.screen, 0).limit || 0 : 0,
        days: days.map(k => Math.round((((watchUse()[k] || {})[u.id]) || 0) / 60000)) })).filter(x => x.days.some(Boolean) || x.kids);
      if (DEMO && !people.some(x => x.days.some(Boolean))) people.forEach((x, i) => { x.days = days.map((_, j) => Math.max(0, Math.round(60 + 50 * Math.sin(i * 2 + j) + (j % 7 > 4 ? 60 : 0)))); });
      return send(res, 200, { days, people, weekly: !((db.settings || {}).kidsWeek || {}).off });
    }
    if (p === '/api/watchtime/weekly' && m === 'POST') { if (adminOnly()) return;
      const b = await readBody(req); db.settings.kidsWeek = { ...(db.settings.kidsWeek || {}), off: b.on === false }; save();
      if (b.test) { const t = await kidsWeekSend(true); return send(res, 200, { sent: !!t, text: t || '' }); }
      return send(res, 200, { on: b.on !== false });
    }
    if (p === '/api/goat/startup' && m === 'GET') { if (adminOnly()) return; return send(res, 200, await goatStartup()); }
    if (p === '/api/goat/status' && m === 'GET') { if (adminOnly()) return; return send(res, 200, { ...goatStatus(), counts: await goatCounts() }); }
    if (p === '/api/goat/import' && m === 'GET') { if (adminOnly()) return; return send(res, 200, goatImport || { state: 'idle' }); }
    // PIA's regions, for picking one in the VPN settings: the list built into the image (kept for an hour).
    if (p === '/api/goat/pia/regions' && m === 'GET') {
      if (adminOnly()) return; if (!goatPia) return send(res, 404, { error: 'Not running inside GoatMediaStackarr' });
      if (!piaRegions || Date.now() - piaRegions.at > 3600e3) {
        try { piaRegions = { at: Date.now(), list: (await goatPia.regions({ local: true })).map(r => ({ id: r.id, name: r.name, country: r.country, pf: r.pf })) }; }
        catch (e) { return send(res, 502, { error: e.message }); }
      }
      return send(res, 200, piaRegions.list);
    }
    // PIA regions by how quickly they answer from here (the fastest first), to pick one by hand.
    if (p === '/api/goat/pia/fastest' && m === 'GET') {
      if (adminOnly()) return; if (!goatPia || !goatPia.latency) return send(res, 404, { error: 'Not running inside GoatMediaStackarr' });
      const pf = new URL(req.url, 'http://x').searchParams.get('pf') === '1';
      let list; try { list = (await goatPia.regions({ local: true })).filter(r => !pf || r.pf); } catch (e) { return send(res, 502, { error: e.message }); }
      const t = await Promise.all(list.map(async r => ({ id: r.id, name: r.name, country: r.country, pf: r.pf, ms: await goatPia.latency(((r.meta || [])[0] || (r.wg || [])[0] || {}).ip) })));
      return send(res, 200, t.filter(x => Number.isFinite(x.ms)).sort((a, b) => a.ms - b.ms).slice(0, 8));
    }
    // Kometa (Stack page): its choices, the Plex servers and whether a TMDB key is there, and the end of its log.
    // Fixing file permissions (Health, and Logs next to an "Access … is denied" line): how the job is going.
    if (p === '/api/goat/fix-perms' && m === 'GET') {
      if (adminOnly()) return;
      const x = await goatControl({ cmd: 'fix-perms-job' }).catch(e => ({ ok: false, error: e.message }));
      return send(res, x.ok ? 200 : 503, x.ok ? { job: x.job || null } : { error: x.error || 'Not available here' });
    }
    if (p === '/api/goat/kometa' && m === 'GET') {
      if (adminOnly()) return;
      const K = require('./lib/kometa'), dir = path.join(GOAT_CONFIG, 'kometa');
      let log = ''; try { const t = fs.readFileSync(require('path').join(dir, 'logs', 'meta.log'), 'utf8'); log = t.split('\n').slice(-60).join('\n').replace(/(token|apikey)(["']?:\s*)\S+/gi, '$1$2…'); } catch {}
      return send(res, 200, { on: !!(GOAT_MANAGED && ((goatRead(GOAT_MANAGED) || {}).extras || []).some(x => x.key === 'kometa')), cfg: (db.settings || {}).kometa || null,
        plex: db.services.filter(x => x.type === 'plex').map(x => ({ id: x.id, name: x.name })), tmdb: !!listKeys().tmdb,
        collections: Object.entries(K.COLLECTIONS).map(([k, v]) => ({ key: k, name: v[0] })), overlays: Object.entries(K.OVERLAYS).map(([k, v]) => ({ key: k, name: v[0] })), log });
    }
    // Membarr: a Discord role → an invite to Plex. Its token, roles and the Plex it invites to.
    if (p === '/api/goat/membarr' && m === 'GET') {
      if (adminOnly()) return;
      const M = require('./lib/membarr'), dir = path.join(GOAT_CONFIG, 'membarr');
      let ini = ''; try { ini = fs.readFileSync(path.join(dir, 'config.ini'), 'utf8'); } catch {}
      let tok = ''; try { tok = fs.readFileSync(path.join(dir, 'token'), 'utf8').trim(); } catch {}
      const c = (db.settings || {}).membarr || {}, id = M.botId(tok);
      return send(res, 200, { on: !!(GOAT_MANAGED && ((goatRead(GOAT_MANAGED) || {}).extras || []).some(x => x.key === 'membarr')), ...M.state(ini), token: !!tok, botId: id, invite: M.inviteUrl(id),
        plexId: c.plex || '', plex: db.services.filter(x => x.type === 'plex').map(x => ({ id: x.id, name: x.name })), seerr: !!((db.settings || {}).outside || {}).seerr });
    }
    if (p === '/api/goat/vpn/speed' && m === 'GET') { if (adminOnly()) return; return send(res, 200, (db.settings || {}).vpnSpeed || null); }
    if (p.startsWith('/api/goat/') && m === 'POST') {
      if (adminOnly()) return;
      if (DEMO) return send(res, 403, { error: 'This is turned off in the demo' });
      // { path } fixes the folder a file is in (from a log line); { all: true } every media and download folder,
      // with Sonarr's, Radarr's and Lidarr's own library folders. The control service checks every folder again.
      if (p === '/api/goat/fix-perms') {
        const b = await readBody(req), path = require('path');
        let paths = [];
        if (b.path) { const f = String(b.path).trim(); let isDir = false; try { isDir = fs.statSync(f).isDirectory(); } catch {} paths = [isDir ? f : path.dirname(f)]; }
        else if (b.all) {
          paths = [process.env.MEDIA_DIR || '/media', process.env.DOWNLOADS_DIR || '/downloads'];
          for (const sv of db.services.filter(x => ['sonarr', 'radarr', 'lidarr'].includes(x.type) && x.managed))
            try { for (const f of await call(sv, `/api/${sv.type === 'lidarr' ? 'v1' : 'v3'}/rootfolder`)) if (f.path) paths.push(f.path); } catch {}
        } else return send(res, 400, { error: 'Say which folder' });
        const x = await goatControl({ cmd: 'fix-perms', paths }).catch(e => ({ ok: false, error: e.message }));
        if (!x.ok) return send(res, 400, { error: x.error || 'Could not start' });
        audit(me.name, 'Fixed file permissions', x.paths.join(', ')); return send(res, 200, { paths: x.paths });
      }
      if (p === '/api/goat/kometa') {
        const K = require('./lib/kometa'), b = await readBody(req), sv = db.services.find(x => x.type === 'plex' && x.id === b.plex) || db.services.find(x => x.type === 'plex');
        if (!sv) return send(res, 400, { error: 'Connect Plex first (Settings, Apps)' });
        const pick = (l, t) => [...new Set((Array.isArray(l) ? l : []).map(String))].filter(k => t[k]);
        const cfg = { plex: sv.id, collections: pick(b.collections, K.COLLECTIONS), overlays: pick(b.overlays, K.OVERLAYS), time: /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time || '') ? b.time : '04:00' };
        let libs; try { libs = ((((await plexGet(sv, '/library/sections')).MediaContainer) || {}).Directory || []).map(d => ({ name: d.title, type: d.type })); } catch (e) { return send(res, 502, { error: 'Could not ask Plex for its libraries: ' + e.message }); }
        let text; try { text = K.build({ plexUrl: sv.url.replace(/\/+$/, ''), plexToken: sv.apiKey, tmdbKey: listKeys().tmdb, libs, collections: cfg.collections, overlays: cfg.overlays, region: strCfg().region }); } catch (e) { return send(res, 400, { error: e.message }); }
        const dir = path.join(GOAT_CONFIG, 'kometa');
        try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(require('path').join(dir, 'config.yml'), text, { mode: 0o600 }); fs.writeFileSync(require('path').join(dir, 'time'), cfg.time + '\n'); if (b.run) fs.writeFileSync(require('path').join(dir, 'run-now'), ''); }
        catch (e) { return send(res, 500, { error: 'Could not write Kometa\'s settings: ' + e.message }); }
        db.settings.kometa = cfg; save(); audit(me.name, 'Changed Kometa', `${cfg.collections.length} collection sets, ${cfg.overlays.length} overlays${b.run ? ', running now' : ''}`);
        const x = await goatControl({ cmd: 'restart', engine: 'kometa' }).catch(e => ({ ok: false, error: e.message }));
        return send(res, 200, { ok: true, restarted: !!(x && x.ok) });
      }
      if (p === '/api/goat/membarr') {
        const M = require('./lib/membarr'), b = await readBody(req), dir = path.join(GOAT_CONFIG, 'membarr');
        const sv = db.services.find(x => x.type === 'plex' && x.id === b.plex) || db.services.find(x => x.type === 'plex');
        if (!sv || !sv.apiKey) return send(res, 400, { error: 'Connect Plex first (Settings, Apps)' });
        const roles = [...new Set(String(b.roles || '').split(',').map(r => r.trim()).filter(Boolean))].slice(0, 10);
        if (!roles.length || roles.some(r => r.length > 100)) return send(res, 400, { error: 'Give the name of the Discord role that gets a Plex invite (like Plex Member)' });
        const token = String(b.token || '').trim();
        if (token && !M.tokenOk(token)) return send(res, 400, { error: 'That does not look like a Discord bot token: copy it again from the Bot page of your app in Discord' });
        let had = false; try { had = !!fs.readFileSync(path.join(dir, 'token'), 'utf8').trim(); } catch {}
        if (!token && !had) return send(res, 400, { error: 'Paste your Discord bot\'s token' });
        let name = ''; try { name = (((await plexGet(sv, '/')) || {}).MediaContainer || {}).friendlyName || ''; } catch (e) { return send(res, 502, { error: 'Could not reach Plex: ' + e.message }); }
        let old = ''; try { old = fs.readFileSync(path.join(dir, 'config.ini'), 'utf8'); } catch {}
        const libs = (Array.isArray(b.libs) && b.libs.length ? b.libs : paMembarrLibs()).map(String).filter(Boolean).slice(0, 50);
        try {
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(path.join(dir, 'config.ini'), M.build(old, { plexToken: sv.apiKey, plexUrl: sv.url, plexName: name, roles, libs }), { mode: 0o600 });
          if (token) fs.writeFileSync(path.join(dir, 'token'), token + '\n', { mode: 0o600 });
          // Invited people are shown where to ask for things (Seerr's outside address).
          const seer = ((db.settings || {}).outside || {}).seerr || '';
          if (seer) fs.writeFileSync(path.join(dir, 'seer_request_url'), seer + '\n'); else fs.rmSync(path.join(dir, 'seer_request_url'), { force: true });
        } catch (e) { return send(res, 500, { error: 'Could not write Membarr\'s settings: ' + e.message }); }
        fs.rmSync(path.join(dir, '.restarts'), { force: true });   // new settings: start now, not after the wait for a crashing one
        db.settings.membarr = { plex: sv.id }; save(); audit(me.name, 'Changed Membarr', `roles ${roles.join(', ')} → ${name || sv.name}${token ? ', new bot token' : ''}`);
        const x = await goatControl({ cmd: 'restart', engine: 'membarr' }).catch(e => ({ ok: false, error: e.message }));
        let tk = token; if (!tk) try { tk = fs.readFileSync(path.join(dir, 'token'), 'utf8').trim(); } catch {}
        return send(res, 200, { ok: true, restarted: !!(x && x.ok), server: name, invite: M.inviteUrl(M.botId(tk)) });
      }
      // The addresses Jellyfin, Seerr and Plex have from outside the home (a Cloudflare hostname, say), for the Open buttons.
      if (p === '/api/goat/outside') {
        const b = await readBody(req), o = {};
        for (const k of ['jellyfin', 'seerr', 'plex', 'rutorrent', 'deluge', 'transmission', 'nzbget', 'emby', 'wizarr']) { const v = String(b[k] || '').trim().replace(/\/+$/, ''); if (v && !/^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(v)) return send(res, 400, { error: `The ${k} address must start with https:// (or http://)` }); if (v) o[k] = v.slice(0, 300); }
        db.settings.outside = o; save(); goatLinks(); return send(res, 200, o);
      }
      if (p === '/api/goat/settings') {
        if (!goatSettings) return send(res, 404, { error: 'Not running inside GoatMediaStackarr' });
        const b = await readBody(req);
        try { goatSettings.update(b); } catch (e) { return send(res, 400, { error: e.message }); }
        audit(me.name, 'Changed container settings', Object.keys(b).join(', ')); return send(res, 200, goatStatus());
      }
      if (p === '/api/goat/vpn-file') {
        const b = await readBody(req), name = String(b.name || ''), text = String(b.content || '');
        const ext = (name.match(/\.(conf|ovpn)$/i) || [])[1];
        if (!ext) return send(res, 400, { error: 'Choose a WireGuard .conf or OpenVPN .ovpn file from your VPN provider' });
        if (!text.trim() || text.length > 200000) return send(res, 400, { error: 'That file is empty or too large' });
        if (ext.toLowerCase() === 'conf' && !/\[Interface\]/i.test(text)) return send(res, 400, { error: 'That does not look like a WireGuard file (no [Interface] section)' });
        if (ext.toLowerCase() === 'ovpn' && !/^\s*remote\s/im.test(text)) return send(res, 400, { error: 'That does not look like an OpenVPN file (no "remote" line)' });
        const dir = path.join(GOAT_CONFIG, 'vpn'); fs.mkdirSync(dir, { recursive: true });
        // One provider file at a time: the VPN uses the first file it finds.
        for (const f of goatVpnFiles()) fs.unlinkSync(path.join(dir, f));
        const safe = path.basename(name.replace(/\\/g, '/')).replace(/[^\w.-]+/g, '_').replace(/^\.+/, '').slice(-80) || 'vpn.' + ext.toLowerCase();
        const file = safe.toLowerCase().endsWith('.' + ext.toLowerCase()) ? safe : safe + '.' + ext.toLowerCase();
        fs.writeFileSync(path.join(dir, file), text, { mode: 0o600 });
        if (goatSettings) goatSettings.update({ vpn: { type: ext.toLowerCase() === 'ovpn' ? 'openvpn' : 'wireguard' } });
        audit(me.name, 'Uploaded a VPN file', file); return send(res, 200, goatStatus());
      }
      if (p === '/api/goat/apply-vpn') { const r = await goatControl({ cmd: 'apply-vpn' }); audit(me.name, 'Applied VPN settings', r.ok ? '' : r.error); return send(res, r.ok ? 200 : 500, r.ok ? goatStatus() : { error: r.error }); }
      if (p === '/api/goat/login') {
        // A new password for one of the logins made for you. The control service checks it and gives it to the app.
        const b = await readBody(req), app = String(b.app || ''), r = await goatControl({ cmd: 'set-login', app, password: typeof b.password === 'string' ? b.password : '' });
        audit(me.name, 'Changed a login password', app + (r.ok ? '' : ': ' + r.error)); return send(res, r.ok ? 200 : 400, r.ok ? goatStatus() : { error: r.error });
      }
      if (p === '/api/goat/rewire') { const r = await goatControl({ cmd: 'rewire' }); return send(res, r.ok ? 200 : 500, r.ok ? {} : { error: r.error }); }
      if (p === '/api/goat/stop' || p === '/api/goat/start') {
        const b = await readBody(req), what = p.endsWith('stop') ? 'stop' : 'start', r = await goatControl({ cmd: what, engine: String(b.engine || '') });
        audit(me.name, what === 'stop' ? 'Stopped an app' : 'Started an app', String(b.engine || '')); return send(res, r.ok ? 200 : 500, r.ok ? {} : { error: r.error });
      }
      if (p === '/api/goat/pack-hold' && m === 'POST') {
        const b = await readBody(req), app = String(b.app || ''), r = await goatControl({ cmd: 'pack-hold', app, on: !!b.on });
        if (r.ok) audit(me.name, b.on ? 'Went back to an app\'s previous version' : 'Back to an app\'s newest version', app + (r.state ? ' ' + r.state.using : ''));
        return send(res, r.ok ? 200 : 500, r.ok ? { state: r.state } : { error: r.error });
      }
      if (p === '/api/goat/restart') {
        const b = await readBody(req), r = await goatControl({ cmd: 'restart', engine: String(b.engine || '') });
        audit(me.name, 'Restarted an app', String(b.engine || '')); return send(res, r.ok ? 200 : 500, r.ok ? {} : { error: r.error });
      }
      if (p === '/api/goat/import/check' || p === '/api/goat/import/start') {
        const b = await readBody(req), kind = String(b.kind || '');
        if (!importer.KINDS[kind]) return send(res, 400, { error: 'Pick Sonarr, Radarr, Lidarr or Prowlarr' });
        if (!/^https?:\/\/[^\s]+$/.test(String(b.url || ''))) return send(res, 400, { error: 'Enter the old app\'s address, like http://192.168.1.10:8989' });
        if (!/^[\w-]{8,100}$/.test(String(b.apiKey || ''))) return send(res, 400, { error: 'Enter the old app\'s API key (Settings → General in that app)' });
        const to = goatTarget2(kind); if (!to) return send(res, 400, { error: `The built-in ${kind} is not running` });
        const from = { url: String(b.url), apiKey: String(b.apiKey) };
        if (p.endsWith('/check')) {
          let pl; try { pl = await importer.plan(kind, from, to); } catch (e) { return send(res, 502, { error: e.message }); }
          const suggest = kind === 'prowlarr' ? [] : pl.roots.map(r => [r, pl.newRoots[0] || '']);
          return send(res, 200, { kind, total: pl.total, already: pl.already, todo: pl.todo, roots: pl.roots, newRoots: pl.newRoots, profiles: pl.profiles, settings: pl.settings || null, suggest });
        }
        if (goatImport && goatImport.state === 'running') return send(res, 409, { error: 'An import is already running' });
        const map = Array.isArray(b.map) ? b.map.filter(x => Array.isArray(x) && x.length === 2).map(([a, c]) => [String(a), String(c)]).slice(0, 50) : [];
        if (kind !== 'prowlarr' && !map.length) return send(res, 400, { error: 'Say where each old folder is inside GoatMediaStackarr' });
        goatImport = { state: 'running', kind, done: 0, total: 0, added: 0, skipped: 0, failed: [], at: Date.now() };
        audit(me.name, 'Started an import', kind + ' from ' + from.url);
        importer.run(kind, from, to, map, pr => { Object.assign(goatImport, pr); }, { settings: b.settings === true })
          .then(r => { Object.assign(goatImport, r, { state: 'done', finished: Date.now() }); if (kind === 'radarr' || kind === 'sonarr') seerrFolderFix([kind], true).catch(() => {}); audit('GoatMediaStackarr', 'Import finished', `${kind}: ${r.added} added, ${r.skipped} already there, ${r.failed.length} failed${r.settings ? `; profiles ${r.settings.profiles.added} added, ${r.settings.profiles.updated} replaced; custom formats ${r.settings.formats.added} added, ${r.settings.formats.updated} replaced` : ''}`); })
          .catch(e => { Object.assign(goatImport, { state: 'error', error: e.message }); });
        return send(res, 200, goatImport);
      }
      // Speed test: downloads and uploads a test file through the VPN (the way the download apps go) and without it.
      if (p === '/api/goat/vpn/speed') {
        if (mon.speedBusy) return send(res, 409, { error: 'A speed test is already running' });
        mon.speedBusy = true;
        try {
          const vpn = await speedRun(true).catch(e => ({ error: e.message })), direct = await speedRun(false).catch(e => ({ error: e.message }));
          if (vpn.error && direct.error) return send(res, 502, { error: vpn.error });
          const v = goatRead(path.join(GOAT_RUN, 'vpn.json')) || {};
          db.settings.vpnSpeed = { at: Date.now(), vpn, direct, country: v.country || '' }; save(); audit(me.name, 'VPN speed test', vpn.error ? vpn.error : `${Math.round(vpn.down / 1e6)} Mbit/s down through the VPN`);
          return send(res, 200, db.settings.vpnSpeed);
        } finally { mon.speedBusy = false; }
      }
      if (p === '/api/goat/leaktest') {
        const vpn = goatRead(path.join(GOAT_RUN, 'vpn.json')) || {};
        let home; try { home = await goatPublicIp(); } catch { return send(res, 502, { error: 'Could not look up this server\'s own address' }); }
        const up = vpn.state === 'up' && !!vpn.ip;
        return send(res, 200, { vpn: { ip: vpn.ip || '', country: vpn.country || '', state: vpn.state || 'off' }, home,
          safe: up && vpn.ip !== home.ip, verdict: !up ? 'The VPN is not connected, so the VPN apps are offline.' : vpn.ip !== home.ip ? 'The VPN apps use the VPN address, not yours.' : 'The VPN apps show your own address: the VPN is not hiding it.' });
      }
      return send(res, 404, { error: 'Not found' });
    }
    // ruTorrent and Deluge answer the same /api/qb/... pages as qBittorrent, through lib/torrentclients.js.
    const tcOf = id => { const x = db.services.find(y => y.id === id); return x && allowed(x) && (x.type === 'qbittorrent' || tclients.TYPES.includes(x.type)) ? x : null; };
    const tcOnly = x => x && x.type !== 'qbittorrent' ? (send(res, 400, { error: `${{ deluge: 'Deluge', transmission: 'Transmission' }[x.type] || 'ruTorrent'} cannot do this here; it is a qBittorrent feature.` }), true) : false;
    if ((r = p.match(/^\/api\/qb\/(\w+)\/list$/))) {
      const s = tcOf(r[1]); if (!s) return send(res, 404, { error: 'Not found' });
      const hit = qbListCache[s.id]; if (hit && Date.now() - hit.t < 800) return send(res, 200, hit.d);
      if (s.type !== 'qbittorrent') { const out = await tclients.clientFor(s).list(); withTrackers(s, out.torrents || [], x => x.trackerUrl || ''); qbListCache[s.id] = { t: Date.now(), d: out }; return send(res, 200, out); }
      const [t, ti, alt] = await Promise.all([qb(s, '/api/v2/torrents/info'), qb(s, '/api/v2/transfer/info'), qb(s, '/api/v2/transfer/speedLimitsMode').catch(() => 0)]);
      const out = { dl: ti.dl_info_speed || 0, ul: ti.up_info_speed || 0, alt: +alt === 1, torrents: t.map(x => ({ hash: x.hash, name: x.name, state: x.state, progress: x.progress,
        dlspeed: x.dlspeed, upspeed: x.upspeed, size: x.size, added: x.added_on, eta: x.eta, ratio: x.ratio, seeds: x.num_seeds, peers: x.num_leechs, category: x.category || '',
        tags: x.tags || '', path: x.save_path, prio: x.priority, tracker: x.tracker })) };
      withTrackers(s, out.torrents, x => x.tracker);
      qbListCache[s.id] = { t: Date.now(), d: out }; return send(res, 200, out);
    }
    // The last days' downloads and uploads in bytes: torrents (qBittorrent) and Usenet (SABnzbd).
    if (p === '/api/traffic' && m === 'GET') {
      const qbs = db.services.filter(x => (x.type === 'qbittorrent' || tclients.TYPES.includes(x.type)) && allowed(x)), sabs = db.services.filter(x => isSab(x) && allowed(x));
      if (!qbs.length && !sabs.length) return send(res, 404, { error: 'Needs qBittorrent or SABnzbd' });
      const n = Math.min(90, Math.max(1, +new URL(req.url, 'http://x').searchParams.get('days') || 7)), days = [], t = db.traffic || { days: {} };
      const usenet = {};
      await Promise.all(sabs.map(async s => { try { const st = await sabGet(s, 'mode=server_stats');
        for (const sv of Object.values((st && st.servers) || {})) for (const [dk, b] of Object.entries(sv.daily || {})) usenet[dk] = (usenet[dk] || 0) + (+b || 0); } catch {} }));
      for (let i = n - 1; i >= 0; i--) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - i); const k = dayKey(d.getTime()), e = t.days[k] || {};
        days.push({ date: k, dl: e.d || 0, ul: e.u || 0, usenet: usenet[k] || 0 }); }
      const sum = f => days.reduce((a, x) => a + f(x), 0);
      return send(res, 200, { days, total: { dl: sum(x => x.dl + x.usenet), ul: sum(x => x.ul) }, torrents: qbs.length > 0, usenetOn: sabs.length > 0, since: Object.keys(t.days).sort()[0] || dayKey(),
        plan: dataPlan(t, usenet) });
    }
    // The data plan: Reset says "a new month of the plan starts now" (it then starts again on that day every month);
    // { day } only moves the day it renews. Admins only.
    if (p === '/api/traffic/plan' && m === 'POST') {
      if (adminOnly()) return;
      const b = await readBody(req), plan = db.settings.dataPlan || {};
      if (b.reset) {
        // What today already counted is set aside, so the new month starts at zero now, not at midnight.
        const t = db.traffic || { days: {} }, e = t.days[dayKey()] || {};
        let usenetToday = 0;
        await Promise.all(db.services.filter(isSab).map(async s => { try { const st = await sabGet(s, 'mode=server_stats');
          for (const sv of Object.values((st && st.servers) || {})) usenetToday += +((sv.daily || {})[dayKey()] || 0); } catch {} }));
        db.settings.dataPlan = { day: new Date().getDate(), start: dayKey(), at: Date.now(), offset: { d: e.d || 0, u: e.u || 0, n: usenetToday } };
        audit(me.name, 'Reset the data plan', 'renews on day ' + new Date().getDate());
      } else if (b.day === null || b.day === 0) { delete db.settings.dataPlan; audit(me.name, 'Turned off the data plan', ''); }
      else {
        const day = Math.round(+b.day);
        if (!(day >= 1 && day <= 31)) return send(res, 400, { error: 'Pick a day from 1 to 31' });
        db.settings.dataPlan = { ...plan, day };
        audit(me.name, 'Changed the data plan', 'renews on day ' + day);
      }
      save();
      return send(res, 200, { plan: db.settings.dataPlan || null });
    }
    if ((r = p.match(/^\/api\/qb\/(\w+)\/act$/)) && m === 'POST') {
      delete qbListCache[r[1]];
      const b = await readBody(req), s = tcOf(r[1]), act = b.action;
      if (deny(act === 'delete' ? 'remove' : 'control', act === 'delete' ? 'remove downloads' : 'control downloads')) return;
      const hashes = b.hashes === 'all' ? 'all' : hs(b.hashes || b.hash);
      if (!s || !hashes) return send(res, 400, { error: 'Bad request' });
      if (hashes === 'all' && !['pause', 'resume'].includes(act)) return send(res, 400, { error: 'Bad request' });
      // Removing torrents that have not met their tracker's seeding rule yet: asked first (a hit and run otherwise).
      if (act === 'delete' && !b.force && hashes !== 'all') {
        const risk = (await ratioItems({ sid: s.id, hashes: hashes.split('|').map(h => h.toLowerCase()) }).catch(() => [])).filter(x => x.risk);
        if (risk.length) return send(res, 409, { error: `${risk.length === 1 ? 'This torrent has' : risk.length + ' torrents have'} not been seeded long enough for ${risk.length === 1 ? 'its tracker' : 'their trackers'} yet`, risk: risk.map(x => ({ name: x.name, host: x.host, need: x.need })) });
      }
      // Also off Sonarr's/Radarr's/Lidarr's queue (blocklisted, searched again) when asked: done first, so they do not
      // report the torrent missing.
      let fromArr = 0;
      if (act === 'delete' && hashes !== 'all' && (b.arr || b.block)) fromArr = await arrQueueRemove(hashes.split('|'), { block: !!b.block, search: !!b.search });
      if (s.type !== 'qbittorrent') {
        if (act === 'location' && adminOnly()) return;
        await tclients.clientFor(s).act(act, hashes === 'all' ? 'all' : hashes.split('|'), { value: b.value, files: !!b.files });
        if (act === 'delete') { audit(me.name, 'Removed downloads', (hashes === 'all' ? 'all' : hashes.split('|').length) + ' torrent(s)' + (b.files ? ' with files' : '') + (b.block ? ', blocklisted' : '') + (b.search ? ', searching again' : '')); return send(res, 200, { fromArr }); }
        return send(res, 200, {});
      }
      const either = async (n, f) => { try { await qb(s, '/api/v2/torrents/' + n[0], f); } catch (e) { if (!e.nf) throw e; await qb(s, '/api/v2/torrents/' + n[1], f); } };
      const f = { hashes };
      if (act === 'pause') await either(['stop', 'pause'], f);
      else if (act === 'resume') await either(['start', 'resume'], f);
      else if (act === 'force') await qb(s, '/api/v2/torrents/setForceStart', { ...f, value: 'true' });
      else if (act === 'recheck') await qb(s, '/api/v2/torrents/recheck', f);
      else if (act === 'reannounce') await qb(s, '/api/v2/torrents/reannounce', f);
      else if (act === 'delete') {
        // With their files: the files go to the recycle bin first (when it can take them).
        const binned = b.files ? await qbBinDelete(s, hashes.split('|'), me.name) : 0;
        if (!b.files) await qb(s, '/api/v2/torrents/delete', { ...f, deleteFiles: 'false' });
        audit(me.name, 'Removed downloads', hashes.split('|').length + ' torrent(s)' + (b.files ? ' with files' : '') + (binned ? ` (${binned} in the recycle bin)` : '') + (b.block ? ', blocklisted' : '') + (b.search ? ', searching again' : ''));
        return send(res, 200, { binned, fromArr });
      }
      else if (['top', 'up', 'down', 'bottom'].includes(act)) await qb(s, '/api/v2/torrents/' + { top: 'topPrio', up: 'increasePrio', down: 'decreasePrio', bottom: 'bottomPrio' }[act], f);
      else if (act === 'category') await qb(s, '/api/v2/torrents/setCategory', { ...f, category: cut(b.value) });
      else if (act === 'addtag' || act === 'rmtag') await qb(s, '/api/v2/torrents/' + (act === 'addtag' ? 'addTags' : 'removeTags'), { ...f, tags: cut(b.value) });
      else if (act === 'location') { if (adminOnly()) return; await qb(s, '/api/v2/torrents/setLocation', { ...f, location: cut(b.value, 500) }); }
      else if (act === 'rename' && !hashes.includes('|')) await qb(s, '/api/v2/torrents/rename', { hash: hashes, name: cut(b.value) });
      else return send(res, 400, { error: 'Unknown action' });
      return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/qb\/(\w+)\/info$/))) {
      const s = tcOf(r[1]), h = new URL(req.url, 'http://x').searchParams.get('hash') || '';
      if (!s || !hs(h) || h.includes('|')) return send(res, 400, { error: 'Bad request' });
      if (s.type !== 'qbittorrent') return send(res, 200, await tclients.clientFor(s).info(h));
      const [pr, files, trk, pe] = await Promise.all([qb(s, '/api/v2/torrents/properties?hash=' + h), qb(s, '/api/v2/torrents/files?hash=' + h),
        qb(s, '/api/v2/torrents/trackers?hash=' + h), qb(s, '/api/v2/sync/torrentPeers?hash=' + h + '&rid=0').catch(() => ({}))]);
      return send(res, 200, {
        props: { path: pr.save_path, size: pr.total_size, added: pr.addition_date, done: pr.completion_date, ratio: pr.share_ratio, down: pr.total_downloaded, up: pr.total_uploaded,
          seedTime: pr.seeding_time, comment: pr.comment, conns: pr.nb_connections },
        files: files.map((x, i) => ({ i: x.index != null ? x.index : i, name: x.name, size: x.size, progress: x.progress, prio: x.priority })),
        trackers: trk.filter(x => /^(https?|udp):/.test(x.url)).map(x => ({ url: x.url, status: x.status, seeds: x.num_seeds, peers: x.num_peers, msg: x.msg })),
        peers: Object.values(pe.peers || {}).slice(0, 100).map(x => ({ ip: x.ip, client: x.client, progress: x.progress, dl: x.dl_speed, up: x.up_speed })) });
    }
    if ((r = p.match(/^\/api\/qb\/(\w+)\/meta$/))) {
      const s = tcOf(r[1]); if (!s) return send(res, 404, { error: 'Not found' });
      if (s.type !== 'qbittorrent') return send(res, 200, { ...(await tclients.clientFor(s).meta()), client: s.type });
      const md = await qb(s, '/api/v2/sync/maindata?rid=0');
      return send(res, 200, { free: (md.server_state || {}).free_space_on_disk, categories: Object.values(md.categories || {}).map(c => ({ name: c.name, path: c.savePath })), tags: md.tags || [] });
    }
    if ((r = p.match(/^\/api\/qb\/(\w+)\/prefs$/))) {
      const s = svcOf(r[1], 'qbittorrent'); if (!s) return send(res, 404, { error: 'Not found' });
      if (m === 'GET') { const a = await qb(s, '/api/v2/app/preferences'), k = v => Math.round((v || 0) / 1024);
        return send(res, 200, { dl: k(a.dl_limit), up: k(a.up_limit), altDl: k(a.alt_dl_limit), altUp: k(a.alt_up_limit) }); }
      if (adminOnly()) return;
      const b = await readBody(req), kb = v => Math.max(0, Math.round(+v || 0)) * 1024;
      await qb(s, '/api/v2/app/setPreferences', { json: JSON.stringify({ dl_limit: kb(b.dl), up_limit: kb(b.up), alt_dl_limit: kb(b.altDl), alt_up_limit: kb(b.altUp) }) });
      return send(res, 200, {});
    }
    // Speed limits per category: { limits: { [category]: { dl, up } } } in KB/s.
    if ((r = p.match(/^\/api\/qb\/(\w+)\/catlimits$/))) {
      if (adminOnly()) return;
      const s = svcOf(r[1], 'qbittorrent'); if (!s) return send(res, 404, { error: 'Not found' });
      if (m === 'GET') { const l = catLimits(s.id); return send(res, 200, { limits: l, now: Object.fromEntries(Object.entries(l).map(([c, x]) => [c, catLimitNow(x)])) }); }
      if (m !== 'PUT') return send(res, 405, { error: 'Method not allowed' });
      const b = await readBody(req), out = {}, kb = v => Math.min(10e6, Math.max(0, Math.round(+v || 0)));
      for (const [c, l] of Object.entries((b && b.limits) || {}).slice(0, 200)) { const n = cut(c, 100).trim(); if (!n || !l) continue;
        const dl = kb(l.dl), up = kb(l.up); if (!dl && !up) continue;
        const from = hm(l.from) != null ? String(l.from).padStart(5, '0') : '', to = hm(l.to) != null ? String(l.to).padStart(5, '0') : '';
        const days = Array.isArray(l.days) ? [...new Set(l.days.map(Number).filter(x => Number.isInteger(x) && x >= 0 && x <= 6))].sort() : [];
        out[n] = { dl, up, ...(from && to && from !== to ? { from, to } : {}), ...(days.length && days.length < 7 ? { days } : {}) }; }
      db.settings.catLimits = { ...(db.settings.catLimits || {}), [s.id]: out }; if (!Object.keys(out).length) delete db.settings.catLimits[s.id]; save();
      audit(me.name, 'Changed speed limits per category', Object.entries(out).map(([c, l]) => `${c}: ${l.dl ? '↓' + l.dl + ' KB/s' : '↓ no limit'} ${l.up ? '↑' + l.up + ' KB/s' : '↑ no limit'}${l.from ? ` ${l.from}–${l.to}` : ''}${l.days ? ' on ' + l.days.map(d => 'Sun Mon Tue Wed Thu Fri Sat'.split(' ')[d]).join(' ') : ''}`).join(', ') || 'none');
      await catLimitTick(s.id).catch(() => {});
      return send(res, 200, { limits: out, now: Object.fromEntries(Object.entries(out).map(([c, x]) => [c, catLimitNow(x)])) });
    }
    if ((r = p.match(/^\/api\/qb\/(\w+)\/alt$/)) && m === 'POST') {
      if (deny('control', 'change speed limits')) return;
      const s = svcOf(r[1], 'qbittorrent'); if (!s) return send(res, 404, { error: 'Not found' });
      await qb(s, '/api/v2/transfer/toggleSpeedLimitsMode', {}); return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/qb\/(\w+)\/(cat|tag)$/)) && m === 'POST') {
      if (adminOnly()) return;
      const b = await readBody(req), s = svcOf(r[1], 'qbittorrent'), n = cut(b.name, 100).trim(); if (!s || !n) return send(res, 400, { error: 'Enter a name' });
      if (r[2] === 'cat') {
        if (b.op === 'create') {
          if (/^[\/\\]|[\/\\]$|\/\/|\\/.test(n)) return send(res, 400, { error: 'A category name cannot start or end with a slash. Use "tv/kids" for a category inside another.' });
          const have = Object.keys((await qb(s, '/api/v2/torrents/categories').catch(() => ({}))) || {});
          if (have.some(x => x.toLowerCase() === n.toLowerCase())) return send(res, 400, { error: `There is already a category called ${n}.` });
          try { await qb(s, '/api/v2/torrents/createCategory', { category: n, savePath: cut(b.path, 500).trim() }); }
          catch (e) { return send(res, 400, { error: 'qBittorrent did not accept that category' + (e.message && !/returned \d+/.test(e.message) ? ': ' + cut(e.message, 200) : '') + '. Use letters, numbers, spaces and dashes.' }); }
          audit(me.name, 'Added a download category', n);
        }
        else if (b.op === 'remove') await qb(s, '/api/v2/torrents/removeCategories', { categories: n });
        else return send(res, 400, { error: 'Bad request' });
      } else if (b.op === 'create') await qb(s, '/api/v2/torrents/createTags', { tags: n });
      else if (b.op === 'remove') await qb(s, '/api/v2/torrents/deleteTags', { tags: n });
      else return send(res, 400, { error: 'Bad request' });
      return send(res, 200, {});
    }
    const rssOf = id => svcOf(id, 'qbittorrent');
    // How often qBittorrent checks the feeds, how many articles it keeps, and whether it reads them and runs the rules at all.
    if ((r = p.match(/^\/api\/rss\/(\w+)\/settings$/))) {
      const s = rssOf(r[1]); if (!s) return send(res, 404, { error: 'Not found' });
      if (m === 'GET') { const pr = await qb(s, '/api/v2/app/preferences'); return send(res, 200, { interval: +pr.rss_refresh_interval || 30, max: +pr.rss_max_articles_per_feed || 50, on: pr.rss_processing_enabled !== false, rules: pr.rss_auto_downloading_enabled !== false }); }
      if (m === 'PUT') {
        if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
        const b = await readBody(req), o = {};
        if (b.interval != null) o.rss_refresh_interval = Math.min(1440, Math.max(1, Math.round(+b.interval) || 30));
        if (b.max != null) o.rss_max_articles_per_feed = Math.min(10000, Math.max(1, Math.round(+b.max) || 50));
        if (b.on != null) o.rss_processing_enabled = !!b.on;
        if (b.rules != null) o.rss_auto_downloading_enabled = !!b.rules;
        await qb(s, '/api/v2/app/setPreferences', { json: JSON.stringify(o) }); audit(me.name, 'RSS settings', JSON.stringify(o));
        return send(res, 200, {});
      }
    }
    if ((r = p.match(/^\/api\/rss\/(\w+)\/feeds$/))) {
      const s = rssOf(r[1]); if (!s) return send(res, 404, { error: 'Not found' });
      return send(res, 200, (await rssItems(s)).map(f => ({ path: f.path, name: f.name, url: f.url, unread: f.articles.filter(a => !a.isRead).length, total: f.articles.length, error: !!f.error })));
    }
    if ((r = p.match(/^\/api\/rss\/(\w+)\/articles$/))) {
      const s = rssOf(r[1]), feed = new URL(req.url, 'http://x').searchParams.get('feed') || ''; if (!s) return send(res, 404, { error: 'Not found' });
      const out = [];
      for (const f of await rssItems(s)) if (!feed || f.path === feed) for (const a of f.articles) out.push({ id: a.id, title: a.title, date: a.date, feed: f.path, read: !!a.isRead });
      out.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
      return send(res, 200, out.slice(0, 300));
    }
    // One article: its description as text and pictures; /about: the poster and plot of what it is.
    if ((r = p.match(/^\/api\/rss\/(\w+)\/article(\/about)?$/)) && m === 'GET') {
      const s = rssOf(r[1]), q = new URL(req.url, 'http://x').searchParams; if (!s) return send(res, 404, { error: 'Not found' });
      const f = (await rssItems(s)).find(x => x.path === q.get('feed')), a = f && f.articles.find(x => x.id === q.get('id'));
      if (!a) return send(res, 404, { error: 'That article is not in the feed any more' });
      if (r[2]) return send(res, 200, { about: await rssAbout(a.title) });
      return send(res, 200, { id: a.id, title: a.title, date: a.date, feed: f.path, read: !!a.isRead, author: cut(a.author || '', 100), page: RSSB.pageOf(a), blocks: RSSB.blocks(RSSB.bodyOf(a), RSSB.address(a.link || '', '') || f.url) });
    }
    if ((r = p.match(/^\/api\/rss\/(\w+)\/(refresh|read)$/)) && m === 'POST') {
      if (deny('control', 'control downloads')) return;
      const s = rssOf(r[1]), b = await readBody(req); if (!s) return send(res, 404, { error: 'Not found' });
      if (r[2] === 'refresh') await qb(s, '/api/v2/rss/refreshItem', { itemPath: cut(b.path, 300) });
      else await qb(s, '/api/v2/rss/markAsRead', { itemPath: cut(b.path, 300), ...(b.id ? { articleId: cut(b.id, 300) } : {}) });
      return send(res, 200, {});
    }
    if (p === '/api/rss/download' && m === 'POST') {
      if (deny('add', 'add downloads')) return;
      const b = await readBody(req), s = rssOf(b.sid); if (!s) return send(res, 404, { error: 'Not found' });
      // Several at once (ticked in the list): one look at the feeds, then each article; says which ones failed.
      if (Array.isArray(b.items)) {
        const feeds = await rssItems(s), failed = []; let added = 0;
        for (const it of b.items.slice(0, 200)) {
          const f = feeds.find(x => x.path === it.feed), a = f && f.articles.find(x => x.id === it.id), url = a && (a.torrentURL || a.link);
          if (!url || !/^(magnet:\?|https?:\/\/)/i.test(url)) { failed.push((a && a.title) || String(it.id || '')); continue; }
          try {
            if (String(await qb(s, '/api/v2/torrents/add', { urls: url, ...addOpts(b) })).trim() === 'Fails.') { failed.push(a.title); continue; }
            added++; qb(s, '/api/v2/rss/markAsRead', { itemPath: f.path, articleId: a.id }).catch(() => {});
          } catch { failed.push(a.title); }
        }
        if (added) feed('@admins', 'download', 'Added to downloads', `${added} RSS article${added === 1 ? '' : 's'}${me.role === 'admin' ? '' : ' by ' + me.name}`, 'downloads');
        return send(res, 200, { added, failed });
      }
      const f = (await rssItems(s)).find(x => x.path === b.feed), a = f && f.articles.find(x => x.id === b.id), url = a && (a.torrentURL || a.link);
      if (!url || !/^(magnet:\?|https?:\/\/)/i.test(url)) return send(res, 400, { error: 'This article has no download link' });
      const out = await qb(s, '/api/v2/torrents/add', { urls: url, ...addOpts(b) });
      if (String(out).trim() === 'Fails.') return send(res, 400, { error: 'qBittorrent could not add that link' });
      qb(s, '/api/v2/rss/markAsRead', { itemPath: f.path, articleId: a.id }).catch(() => {});
      return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/rss\/(\w+)\/rules$/)) && m === 'GET') {
      const s = rssOf(r[1]); if (!s) return send(res, 404, { error: 'Not found' });
      const rules = await qb(s, '/api/v2/rss/rules');
      return send(res, 200, { rules: Object.entries(rules || {}).filter(([n]) => n !== '__mh_preview__').map(([name, v]) => ({ name, ...v })),
        feeds: (await rssItems(s)).map(f => ({ path: f.path, url: f.url })) });
    }
    if ((r = p.match(/^\/api\/rss\/(\w+)\/matches$/))) {
      const s = rssOf(r[1]); if (!s) return send(res, 404, { error: 'Not found' });
      return send(res, 200, await qb(s, '/api/v2/rss/matchingArticles?ruleName=' + encodeURIComponent(new URL(req.url, 'http://x').searchParams.get('name') || '')));
    }
    if ((r = p.match(/^\/api\/rss\/(\w+)\/(feed|rule)$/)) && m === 'POST') {
      if (adminOnly()) return;
      const s = rssOf(r[1]), b = await readBody(req); if (!s) return send(res, 404, { error: 'Not found' });
      if (r[2] === 'feed') {
        if (b.op === 'add') {
          if (!/^https?:\/\//i.test(b.url || '')) return send(res, 400, { error: 'Enter the feed web address (starts with http)' });
          await qb(s, '/api/v2/rss/addFeed', { url: cut(b.url, 1000), ...(b.path ? { path: cut(b.path, 300) } : {}) });
        } else if (b.op === 'remove') await qb(s, '/api/v2/rss/removeItem', { path: cut(b.path, 300) });
        else return send(res, 400, { error: 'Bad request' });
        return send(res, 200, {});
      }
      const name = cut(b.name, 120).trim();
      if (b.op === 'set') {
        if (!name || name === '__mh_preview__') return send(res, 400, { error: 'Give the rule a name' });
        await qb(s, '/api/v2/rss/setRule', { ruleName: name, ruleDef: JSON.stringify(ruleDef(b.rule || {})) }); return send(res, 200, {});
      }
      if (b.op === 'remove') { await qb(s, '/api/v2/rss/removeRule', { ruleName: name }); return send(res, 200, {}); }
      if (b.op === 'preview') {
        await qb(s, '/api/v2/rss/setRule', { ruleName: '__mh_preview__', ruleDef: JSON.stringify({ ...ruleDef(b.rule || {}), enabled: false }) });
        try { return send(res, 200, await qb(s, '/api/v2/rss/matchingArticles?ruleName=__mh_preview__')); }
        finally { await qb(s, '/api/v2/rss/removeRule', { ruleName: '__mh_preview__' }).catch(() => {}); }
      }
      return send(res, 400, { error: 'Bad request' });
    }
    if ((r = p.match(/^\/api\/jackett\/(\w+)\/indexers$/)) && m === 'GET') {
      const s = svcOf(r[1], 'jackett'); if (!s) return send(res, 404, { error: 'Not found' });
      const l = await jkList(s, true);
      return send(res, 200, (Array.isArray(l) ? l : []).map(x => ({ id: String(x.id), name: String(x.name || x.id), type: String(x.type || ''), language: String(x.language || ''),
        site: /^https?:\/\//.test(x.site_link || '') ? x.site_link : '', error: String(x.last_error || '').slice(0, 300) })));
    }
    if ((r = p.match(/^\/api\/jackett\/(\w+)\/indexers\/([\w.-]+|all)\/test$/)) && m === 'POST') {
      const s = svcOf(r[1], 'jackett'); if (!s) return send(res, 404, { error: 'Not found' });
      const one = async id => { try { const x = await jkTorznab(s, id, 't=search&q=test&limit=1'); if (x.ok && !/<error\b/i.test(x.text)) return { id, ok: true, error: '' };
        return { id, ok: false, error: (/<error\b[^>]*description="([^"]*)"/i.exec(x.text) || [])[1] || 'Jackett answered with an error (' + (x.ok ? 'in its reply' : 'not found') + ')' }; } catch (e) { return { id, ok: false, error: e.name === 'TimeoutError' ? 'The indexer took too long to answer' : e.message }; } };
      if (r[2] !== 'all') return send(res, 200, await one(r[2]));
      const ids = (await jkList(s, true)).map(x => String(x.id)), out = [];
      for (let i = 0; i < ids.length; i += 4) out.push(...await Promise.all(ids.slice(i, i + 4).map(one)));
      return send(res, 200, out);
    }
    if ((r = p.match(/^\/api\/jackett\/(\w+)$/))) {
      const s = svcOf(r[1], 'jackett'); if (!s) return send(res, 404, { error: 'Not found' });
      const term = new URL(req.url, 'http://x').searchParams.get('term') || '';
      const x = await fetch(`${s.url.replace(/\/+$/, '')}/api/v2.0/indexers/all/results?apikey=${encodeURIComponent(s.apiKey)}&Query=${encodeURIComponent(term)}`, { signal: AbortSignal.timeout(40000) });
      if (!x.ok) throw new Error('Jackett returned ' + x.status);
      const d = await x.json();
      return send(res, 200, (d.Results || []).sort((a, b) => (b.Seeders || 0) - (a.Seeders || 0)).slice(0, 30)
        .map(i => { if (grabCache.size > 300) grabCache.clear(); const id = uid(); grabCache.set(id, { u: i.MagnetUri || i.Link });
          return { id, title: i.Title, size: i.Size, seeders: i.Seeders || 0, tracker: i.Tracker }; }));
    }
    if ((r = p.match(/^\/api\/unraid\/(\w+)$/)) && m === 'GET') {
      const s = svcOf(r[1], 'unraid'); if (!s) return send(res, 404, { error: 'Not found' });
      const out = { containers: [], errors: [], notes: [] };
      const part = async (q, f, soft) => { try { f(await gql(s, q)); } catch (e) { (soft ? out.notes : out.errors).push(e.message); } };
      if (new URL(req.url, 'http://x').searchParams.get('fast')) {
        try { Object.assign(out, await unraidMetrics(s)); } catch (e) { out.errors.push(e.message); }
        return send(res, 200, out);
      }
      await Promise.all([
        part('{ info { os { hostname } } array { state capacity { kilobytes { used total } } } }', d => {
          out.host = d.info.os.hostname; out.arrayState = d.array.state;
          out.used = +d.array.capacity.kilobytes.used; out.total = +d.array.capacity.kilobytes.total; }),
        unraidMetrics(s).then(o => Object.assign(out, o)).catch(e => out.errors.push(e.message)),
        part('{ docker { containers { id names state } } }', d => { out.containers = d.docker.containers.map(c => ({ id: c.id, name: (c.names[0] || '').replace(/^\//, ''), state: c.state })); }),
        part('{ array { parityCheckStatus { status progress errors running } disks { name temp status } parities { name temp status } caches { name temp status } } }', d => {
          const a = d.array, tag = (l, r) => (l || []).map(x => ({ name: x.name, role: r, temp: x.temp, status: x.status }));
          out.disks = [...tag(a.parities, 'Parity'), ...tag(a.disks, 'Data'), ...tag(a.caches, 'Cache')]; out.parity = a.parityCheckStatus || null;
        }, true),
        part('{ shares { name free used size } }', d => { out.shares = (d.shares || []).map(x => ({ name: x.name, free: +x.free, used: +x.used, size: +x.size })); }, true),
        (async () => {
          const cpuOut = d => { out.uptime = d.info.os && d.info.os.uptime || ''; const c = d.info.cpu; if (!c) { out.cpuInfo = null; return; }
            const nm = String(c.brand || '').replace(/\((R|TM)\)|\u00ae|\u2122/gi, '').replace(/\s+/g, ' ').trim(), mf = String(c.manufacturer || '').replace(/\((R|TM)\)|\u00ae|\u2122/gi, '').replace(/\s+/g, ' ').trim();
            out.cpuInfo = { brand: cut(mf && !nm.toLowerCase().startsWith(mf.toLowerCase()) ? mf + ' ' + nm : nm, 120), cores: c.cores || 0, threads: c.threads || 0, ghz: +c.speed > 0 ? +(+c.speed).toFixed(1) : 0 }; };
          await part('{ info { os { uptime } cpu { manufacturer brand cores threads speed } } }', cpuOut, true);
          if (!out.cpuInfo) { out.notes.pop(); await part('{ info { os { uptime } cpu { brand cores threads } } }', cpuOut, true); }
        })(),
        part('{ docker { containers { id image status } } }', d => { out.meta = {}; for (const c of d.docker.containers) out.meta[c.id] = { image: cut(c.image, 100), status: cut(c.status, 60) }; }, true),
        part('{ docker { containers { id labels } } }', d => {
          out.icons = {};
          for (const c of d.docker.containers) {
            let l = c.labels; if (typeof l === 'string') { try { l = JSON.parse(l); } catch { l = null; } }
            const v = l && typeof l === 'object' ? l['net.unraid.docker.icon'] : '';
            try { const u = new URL(String(v || '')); if (u.protocol === 'https:' && !u.username && !u.password && !/(api_?key|token|passkey|secret)=/i.test(u.search)) out.icons[c.id] = u.href.slice(0, 400); } catch {}
          }
        }, true),
        part('{ docker { containers { id isUpdateAvailable } } }', d => { out.updates = {}; for (const c of d.docker.containers) if (c.isUpdateAvailable) out.updates[c.id] = true; }, true),
        // Each container's own web page (its "WebUI" in Unraid), for the Open button.
        part('{ docker { containers { id labels ports { privatePort publicPort } } } }', d => { out.webui = {}; const host = (() => { try { return new URL(s.url).hostname; } catch { return ''; } })();
          for (const c of d.docker.containers) { const u = unraidWebUi(c, host); if (u) out.webui[c.id] = u; } }, true)
      ]);
      return send(res, 200, out);
    }
    // Wizarr: a new invite link (Wizarr makes the account on Plex, Jellyfin or Emby). Admins only.
    if ((r = p.match(/^\/api\/wizarr\/(\w+)\/invite$/)) && m === 'POST') {
      if (adminOnly()) return;
      if (DEMO) return send(res, 403, { error: 'This is turned off in the demo' });
      const sv = db.services.find(x => x.id === r[1] && x.type === 'wizarr'); if (!sv) return send(res, 404, { error: 'Not found' });
      const b = await readBody(req), base = sv.url.replace(/\/+$/, ''), h = { 'X-API-Key': sv.apiKey || '', 'Content-Type': 'application/json', Accept: 'application/json' };
      const days = Math.max(0, Math.min(365, +b.days || 0)), uses = Math.max(0, Math.min(100, +b.uses || 0));
      // Every media server Wizarr knows, so the link works for whichever one the person uses.
      let servers = []; try { const x = await fetch(base + '/api/servers', { headers: h, signal: AbortSignal.timeout(10000) }); if (x.ok) { const d = await x.json(); servers = (Array.isArray(d) ? d : d.servers || []).map(s => s.id).filter(v => v != null); } } catch {}
      if (!servers.length) return send(res, 400, { error: 'Wizarr has no media server yet: in Wizarr, Settings, Media servers, add your Plex, Jellyfin or Emby first' });
      // Wizarr's links last a day, a week, a month or for ever: the nearest one that is not shorter than asked.
      const body = { expires_in_days: !days ? null : days <= 1 ? 1 : days <= 7 ? 7 : 30, unlimited: uses === 0, server_ids: servers };
      let x; try { x = await fetch(base + '/api/invitations', { method: 'POST', headers: h, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) }); } catch (e) { return send(res, 502, { error: 'Could not reach Wizarr: ' + e.message }); }
      const d = await x.json().catch(() => ({}));
      if (!x.ok) return send(res, 502, { error: 'Wizarr said: ' + cut(d.error || d.message || x.status, 200) });
      const inv = d.invitation || d, code = inv.code || inv.invite_code || '';
      // Wizarr answers with a path (/j/CODE): the link is made with Wizarr's outside address (Stack, From outside your
      // home), or else this server's own name with Wizarr's port, never 127.0.0.1, which only works inside the container.
      const outside = String((db.settings.outside || {}).wizarr || '').replace(/\/+$/, '');
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().replace(/:\d+$/, '');
      const inside = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(base);
      const pub = outside || (!inside ? base : host && !/^(127\.|localhost$)/.test(host) ? `http://${host}:${(base.match(/:(\d+)$/) || [, '5690'])[1]}` : base);
      let path = inv.url || inv.invite_url || (code ? `/j/${code}` : '');
      if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(path)) path = path.replace(/^https?:\/\/[^/]+/i, '');
      const url = !path ? '' : /^https?:\/\//i.test(path) ? path : pub + (path.startsWith('/') ? '' : '/') + path;
      if (!url) return send(res, 502, { error: 'Wizarr did not send a link' });
      audit(me.name, 'Made a Wizarr invite', code || url); return send(res, 200, { url, code });
    }
    // Audiobookshelf: what the person is listening to and what was added lately (the token's account), for Home.
    if ((r = p.match(/^\/api\/abs\/(\w+)\/home$/)) && m === 'GET') {
      const sv = db.services.find(x => x.id === r[1] && x.type === 'audiobookshelf' && allowed(x)); if (!sv) return send(res, 404, { error: 'Not found' });
      const get = async pth => { const x = await fetch(sv.url.replace(/\/+$/, '') + pth, { headers: { Authorization: 'Bearer ' + (sv.apiKey || '') }, signal: AbortSignal.timeout(10000) }); if (!x.ok) throw new Error('Audiobookshelf returned ' + x.status); return x.json(); };
      const item = x => { const md = ((x.media || {}).metadata) || {}; return { id: String(x.id), title: cut(md.title || x.name || '', 120), sub: cut(md.authorName || md.author || (x.mediaType === 'podcast' ? 'Podcast' : ''), 120), kind: x.mediaType || 'book' }; };
      const [meR, prog, libs] = await Promise.all([get('/api/me').catch(() => ({})), get('/api/me/items-in-progress').catch(() => ({})), get('/api/libraries').catch(() => ({}))]);
      const pr = new Map(((meR || {}).mediaProgress || []).filter(x => !x.episodeId).map(x => [String(x.libraryItemId), +x.progress || 0]));
      const cont = ((prog || {}).libraryItems || []).slice(0, 16).map(x => ({ ...item(x), progress: pr.get(String(x.id)) || 0 }));
      const recent = (await Promise.all(((libs || {}).libraries || []).slice(0, 6).map(l => get(`/api/libraries/${encodeURIComponent(l.id)}/items?sort=addedAt&desc=1&limit=12&minified=1`).then(d => (d.results || []).map(x => ({ ...item(x), added: +x.addedAt || 0 }))).catch(() => []))))
        .flat().sort((a, b) => b.added - a.added).slice(0, 18);
      return send(res, 200, { cont, recent, open: sv.url.replace(/\/+$/, '') });
    }
    if ((r = p.match(/^\/api\/abs\/(\w+)\/cover\/([\w-]{1,64})$/)) && m === 'GET') {
      const sv = db.services.find(x => x.id === r[1] && x.type === 'audiobookshelf' && allowed(x)); if (!sv) return send(res, 404, { error: 'Not found' });
      const x = await fetch(`${sv.url.replace(/\/+$/, '')}/api/items/${r[2]}/cover?width=400`, { headers: { Authorization: 'Bearer ' + (sv.apiKey || '') }, signal: AbortSignal.timeout(10000) });
      if (!x.ok) return send(res, 404, { error: 'No cover' });
      res.writeHead(200, { 'Content-Type': x.headers.get('content-type') || 'image/jpeg', 'Cache-Control': 'private, max-age=86400' });
      return res.end(Buffer.from(await x.arrayBuffer()));
    }
    // A title's page in the app (from Continue watching or Recently added): what it is, where the person stopped,
    // its seasons or episodes, and whether they may play it here or save it to the phone.
    if (p === '/api/media/item' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, sv = db.services.find(x => x.id === q.get('sid') && isMS(x) && allowed(x)), key = cut(String(q.get('key') || ''), 80);
      if (!sv || !key) return send(res, 400, { error: 'Pick a title on Plex or Jellyfin' });
      try { let it = await mediaItem(me, sv, key, String(q.get('season') || ''));
        // Spoiler-free: the story and pictures of episodes not watched yet stay hidden.
        if (me.spoilerFree && it && q.get('spoil') !== '1') { if (it.kind === 'episode') it = CATCH.hideEp(it); if (Array.isArray(it.episodes)) it.episodes = it.episodes.map(CATCH.hideEp); }
        return send(res, 200, it); } catch (e) { return send(res, e.code || 502, { error: e.message || 'Could not read that title' }); }
    }
    // Offline sync: the next episodes of a show this person has not watched, for the phone to keep saved.
    if (p === '/api/offline/next' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, sv = db.services.find(x => x.id === q.get('sid') && isMS(x) && allowed(x)), show = String(q.get('show') || '');
      if (!sv || !show) return send(res, 400, { error: 'Pick a show on Plex or Jellyfin' });
      if (!(await offlineMay(me, sv, show).catch(() => false))) return send(res, 403, { error: 'Saving to the phone is not available for this show on your profile' });
      return send(res, 200, await nextUnwatched(me, sv, show, Math.min(5, Math.max(1, +q.get('n') || 2))));
    }
    // Where a movie or show from the library can be watched: each Plex, Jellyfin or Emby this profile may use that has
    // it, with a link to open it there and, when the profile may play it here, what Play starts (the movie, or the
    // show's next episode not watched yet).
    if (p === '/api/watch/where' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, tv = q.get('kind') === 'tv', tmdb = String(+q.get('tmdb') || ''), title = cut(String(q.get('title') || ''), 200).trim(), yr = +q.get('year') || 0;
      if (!tmdb && !title) return send(res, 400, { error: 'Which title?' });
      const ck = `watch:${me.id}:${tv ? 'tv' : 'movie'}:${tmdb}:${title.toLowerCase()}:${yr}`, hit = watchCache.get(ck);
      if (hit && hit.t > Date.now() - 60e3) return send(res, 200, hit.v);
      const same = (t, y) => !!title && String(t || '').trim().toLowerCase() === title.toLowerCase() && (!yr || !y || Math.abs(+y - yr) <= 1);
      const out = [];
      await Promise.all(db.services.filter(x => isMS(x) && allowed(x)).map(async sv => { try {
        let key = '';
        if (sv.type === 'plex') {
          const d = await plexGet(sv, `/hubs/search?query=${encodeURIComponent(title || tmdb)}&includeGuids=1&limit=30`);
          const items = (((d.MediaContainer || {}).Hub) || []).flatMap(h => h.Metadata || []).filter(x => x.type === (tv ? 'show' : 'movie'));
          const it = items.find(x => tmdb && (x.Guid || []).some(g => g.id === 'tmdb://' + tmdb)) || items.find(x => same(x.title, x.year));
          key = it ? String(it.ratingKey) : '';
        } else {
          const d = await (await jfGet(sv, `/Items?Recursive=true&IncludeItemTypes=${tv ? 'Series' : 'Movie'}&searchTerm=${encodeURIComponent(title)}&Fields=ProviderIds&Limit=30`)).json();
          const items = (d && d.Items) || [];
          const it = items.find(x => tmdb && String((x.ProviderIds || {}).Tmdb || '') === tmdb) || items.find(x => same(x.Name, x.ProductionYear));
          key = it ? String(it.Id) : '';
        }
        if (!key) return;
        // Not shown at all when this profile may not see it there (a library kept from them, a kids profile).
        const may = await offlineMay(me, sv, key).catch(() => false);
        if (!may && me.role !== 'admin') return;
        let machine = '', server = '';
        const mid = globalThis.__plexMid || (globalThis.__plexMid = {});
        if (sv.type === 'plex') { if (!mid[sv.id]) try { mid[sv.id] = (((await plexGet(sv, '/identity')).MediaContainer) || {}).machineIdentifier || ''; } catch {} machine = mid[sv.id] || ''; }
        else try { server = ((await (await jfGet(sv, '/System/Info/Public')).json()) || {}).Id || ''; } catch {}
        let play = null;
        if (may && !me.kids) {
          if (!tv) play = { key, sub: '' };
          else { const n = await nextUnwatched(me, sv, key, 1).catch(() => ({ items: [] })); if (n.items[0]) play = { key: n.items[0].key, sub: n.items[0].sub }; }
        }
        out.push({ sid: sv.id, app: sv.type, name: sv.name, managed: !!sv.managed, url: sv.managed ? '' : String(sv.url || ''), key, machine, server, play });
      } catch {} }));
      // Plex first, then Jellyfin and Emby, as the services are listed.
      out.sort((a, b) => db.services.findIndex(x => x.id === a.sid) - db.services.findIndex(x => x.id === b.sid));
      watchCache.set(ck, { t: Date.now(), v: out }); if (watchCache.size > 500) watchCache.delete(watchCache.keys().next().value);
      return send(res, 200, out);
    }
    // The app's player: a link to play a movie or episode with, the original (seekable, every track) or made smaller.
    if (p === '/api/play' && m === 'POST') {
      const b = await readBody(req), sv = db.services.find(x => x.id === b.sid && isMS(x) && allowed(x)), q = String(b.q || 'orig');
      if (!sv || !b.key || !(q in OFF_Q)) return send(res, 400, { error: 'Pick a movie or episode on Plex or Jellyfin' });
      // Daily screen time: nothing more to save for later once today's time is used up.
      if (screenOver(me)) return send(res, 403, { error: screenMsg(me), screen: true });
      if (BED.isNow(me.bedtime)) return send(res, 403, { error: `It is bedtime: nothing plays ${BED.until(me.bedtime)}. Sleep well!`, bedtime: true });
      if (screenOver(me)) return send(res, 403, { error: screenMsg(me), screen: true });
      if (!(await offlineMay(me, sv, String(b.key)).catch(() => false))) return send(res, 403, { error: 'Playing in the app is not available for this title on your profile. Open it in Plex or Jellyfin.' });
      const t = crypto.randomBytes(24).toString('hex'), key = cut(String(b.key), 80), name = cut(String(b.title || 'Video') + (b.sub ? ' - ' + b.sub : ''), 120), exp = Date.now() + 12 * 3600e3;
      for (const [k, v] of playTickets) if (v.exp < Date.now()) playTickets.delete(k);
      for (const [k, v] of offTickets) if (v.exp < Date.now()) offTickets.delete(k);
      // How long it is (to start part way: [at] is the part watched, or [from] seconds in).
      // Where the intro and the credits are too (for "Skip intro" and "Next episode"), when the server knows.
      let duration = 0, markers = [], audio = null, sub = null, resume = 0;
      // The sound tracks and subtitles it has, for the player's menu; [b.audio] and [b.subs] (-1: none) pick them.
      const tracks = { audio: [], subs: [] }, pick = v => v === undefined || v === null || v === '' || !Number.isFinite(+v) ? null : +v;
      let wantA = pick(b.audio), wantS = pick(b.subs);   // [b.sub] is the episode's name
      // Or by language (the next episode keeps the language picked for the last one).
      const aLang = String(b.audioLang || '').slice(0, 8).toLowerCase(), sLang = String(b.subLang || '').slice(0, 8).toLowerCase();
      try {
        if (sv.type === 'plex') {
          const md = ((((await plexGet(sv, '/library/metadata/' + encodeURIComponent(key) + '?includeMarkers=1')).MediaContainer) || {}).Metadata || [{}])[0];
          duration = Math.round(md.duration / 1000) || 0; markers = MARKS.fromPlex(md);
          // Where you stopped, as Plex knows it (the owner's account: an admin's).
          if (me.role === 'admin' && md.viewOffset) resume = Math.floor(md.viewOffset / 1000);
          const part = (((md.Media || [])[0] || {}).Part || [])[0];
          if (part) {
            const st0 = part.Stream || [];
            if (wantA == null && aLang) { const x = st0.find(z => z.streamType === 2 && sameLang(aLang, z.languageCode)); if (x && !x.selected) wantA = x.id; }
            if (wantS == null && sLang) { const x = sLang === 'off' ? null : st0.find(z => z.streamType === 3 && sameLang(sLang, z.languageCode)); if (sLang === 'off' ? st0.some(z => z.streamType === 3 && z.selected) : x && !x.selected) wantS = x ? x.id : -1; }
            // Plex makes the stream with the tracks chosen for this file (it remembers the choice for next time too).
            if ((wantA != null && wantA > 0) || wantS != null) {
              const ps = new URLSearchParams({ allParts: '1' });
              if (wantA != null && wantA > 0) ps.set('audioStreamID', String(wantA));
              if (wantS != null) ps.set('subtitleStreamID', String(wantS < 0 ? 0 : wantS));
              await fetch(`${sv.url.replace(/\/+$/, '')}/library/parts/${encodeURIComponent(part.id)}?${ps}`, { method: 'PUT', headers: { 'X-Plex-Token': sv.apiKey || '' }, signal: AbortSignal.timeout(8000) }).catch(() => {});
            }
            const st = part.Stream || [], label = x => cut(String(x.extendedDisplayTitle || x.displayTitle || x.language || ('Track ' + x.index)), 80);
            let anyS = false;
            for (const x of st) {
              if (x.streamType === 2) tracks.audio.push({ id: x.id, label: label(x), lang: x.languageCode || '', on: wantA > 0 ? x.id === wantA : !!x.selected });
              if (x.streamType === 3) { const on = wantS != null ? x.id === wantS : !!x.selected; anyS = anyS || on; tracks.subs.push({ id: x.id, label: label(x), lang: x.languageCode || '', on }); }
            }
            if (tracks.subs.length) tracks.subs.unshift({ id: -1, label: 'Off', lang: '', on: !anyS });
          }
        } else {
          const it = (((await (await jfGet(sv, `/Items?Ids=${encodeURIComponent(key)}&Fields=RunTimeTicks,Chapters,MediaStreams`)).json()).Items || [{}])[0]);
          const ms = it.MediaStreams || [];
          // A smaller stream carries one sound track: the one picked, else the person's language when the video has it.
          if (wantA == null && aLang) { const x = ms.find(z => z.Type === 'Audio' && sameLang(aLang, z.Language)); if (x) wantA = x.Index; }
          if (wantS == null && sLang && sLang !== 'off') { const x = ms.find(z => z.Type === 'Subtitle' && sameLang(sLang, z.Language)); if (x) wantS = x.Index; }
          if (wantA != null && ms.some(x => x.Type === 'Audio' && x.Index === wantA)) audio = wantA;
          else for (const c of me.audioLangs || []) { const a = ms.find(x => x.Type === 'Audio' && langIs(c, x.Language)); if (a) { audio = a.Index; break; } }
          if (wantS != null && wantS >= 0 && ms.some(x => x.Type === 'Subtitle' && x.Index === wantS)) sub = wantS;
          const dA = audio != null ? audio : (ms.find(x => x.Type === 'Audio' && x.IsDefault) || ms.find(x => x.Type === 'Audio') || {}).Index;
          const label = x => cut(String(x.DisplayTitle || x.Language || ('Track ' + x.Index)), 80);
          for (const x of ms) {
            if (x.Type === 'Audio') tracks.audio.push({ id: x.Index, label: label(x), lang: x.Language || '', on: x.Index === dA });
            if (x.Type === 'Subtitle') tracks.subs.push({ id: x.Index, label: label(x), lang: x.Language || '', on: x.Index === sub });
          }
          if (tracks.subs.length) tracks.subs.unshift({ id: -1, label: 'Off', lang: '', on: sub == null });
          // Where this person stopped, as Jellyfin or Emby knows it (their own account there).
          try { const ju = await jfUserOf(sv, me); if (ju) { const ud = ((await (await jfGet(sv, `/Users/${ju.Id}/Items/${encodeURIComponent(key)}`)).json()) || {}).UserData || {}; resume = Math.floor((ud.PlaybackPositionTicks || 0) / 1e7); } } catch {}
          duration = Math.round((it.RunTimeTicks || 0) / 1e7);
          if (sv.type === 'emby') markers = MARKS.fromChapters(it.Chapters, duration);
          else {
            const j = pth => jfGet(sv, pth).then(x => x.json()).catch(() => null), k = encodeURIComponent(key);
            markers = MARKS.fromSegments(await j('/MediaSegments/' + k));
            if (!markers.length) markers = MARKS.fromIntroSkipper(await j(`/Episode/${k}/Timestamps`) || await j(`/Episode/${k}/IntroTimestamps/v1`));
          }
        }
      } catch {}
      let from = Math.max(0, Math.floor(Number(b.from) || 0));
      if (!from && b.at > 0 && b.at < 0.95 && duration) from = Math.floor(duration * b.at);
      if (duration && from > duration - 5) from = 0;
      if (resume && duration && resume > duration - 30) resume = 0;
      if (q === 'orig') { offTickets.set(t, { uid: me.id, sid: sv.id, key, q, name, exp }); return send(res, 200, { url: '/api/offline/file/' + t, hls: false, duration, from, markers, resume }); }
      playTickets.set(t, { uid: me.id, sid: sv.id, key, q, exp, from, session: crypto.randomBytes(8).toString('hex'), web: b.client === 'web', ...(audio != null ? { audio } : {}), ...(sub != null ? { sub } : {}) });
      // A smaller stream starts at [from]: the player's time 0 is [from] seconds in.
      return send(res, 200, { url: `/api/play/${t}/master.m3u8`, hls: true, duration, from, markers, tracks, resume });
    }
    // The episodes either side of the one playing, for the player's previous and next buttons.
    if (p === '/api/play/around' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, sv = db.services.find(x => x.id === q.get('sid') && isMS(x) && allowed(x)), key = String(q.get('key') || '');
      if (!sv || !key) return send(res, 400, { error: 'Pick an episode on Plex or Jellyfin' });
      const r = await episodeSiblings(sv, key).catch(() => ({ prev: null, next: null }));
      // Only what this profile may play.
      for (const k of ['prev', 'next']) if (r[k] && !(await offlineMay(me, sv, r[k].key).catch(() => false))) r[k] = null;
      return send(res, 200, r);
    }
    // Where the player is: Plex (an admin's own account: Plex's key is the owner's) or Jellyfin and Emby (their own
    // account there) remember it, so Continue watching on the TV, the phone and here all carry on from it.
    if (p === '/api/play/progress' && m === 'POST') {
      const b = await readBody(req), sv = db.services.find(x => x.id === b.sid && isMS(x) && allowed(x)), key = String(b.key || '');
      const pos = Math.max(0, Math.floor(+b.pos || 0)), dur = Math.max(0, Math.floor(+b.dur || 0)), state = ['playing', 'paused', 'stopped'].includes(b.state) ? b.state : 'playing';
      if (!sv || !key || me.kids) return send(res, 200, { ok: false });
      try {
        if (sv.type === 'plex') {
          if (me.role !== 'admin') return send(res, 200, { ok: false });
          const ps = new URLSearchParams({ ratingKey: key, key: '/library/metadata/' + key, state, time: String(pos * 1000), duration: String(dur * 1000), identifier: 'com.plexapp.plugins.library' });
          const r = await fetch(`${sv.url.replace(/\/+$/, '')}/:/timeline?${ps}`, { headers: { 'X-Plex-Token': sv.apiKey || '', 'X-Plex-Client-Identifier': 'goatmediastackarr-web-' + me.id, 'X-Plex-Product': 'GoatMediaStackarr', 'X-Plex-Device-Name': 'GoatMediaStackarr' }, signal: AbortSignal.timeout(8000) });
          return send(res, 200, { ok: r.ok });
        }
        const ju = await jfUserOf(sv, me); if (!ju) return send(res, 200, { ok: false });
        const ticks = pos * 1e7, k = encodeURIComponent(key);
        // Jellyfin 10.9 and newer, then older Jellyfin and Emby.
        for (const [path, o] of [[`/UserItems/${k}/UserData?userId=${ju.Id}`, { method: 'POST', body: JSON.stringify({ PlaybackPositionTicks: ticks, LastPlayedDate: new Date().toISOString() }) }],
          [`/Users/${ju.Id}/Items/${k}/UserData`, { method: 'POST', body: JSON.stringify({ PlaybackPositionTicks: ticks, LastPlayedDate: new Date().toISOString() }) }],
          [`/Users/${ju.Id}/PlayingItems/${k}/Progress?PositionTicks=${ticks}`, { method: 'POST' }]]) {
          const r = await jfGet(sv, path, { ...o, headers: { 'Content-Type': 'application/json' } }).catch(() => null);
          if (r && r.ok) return send(res, 200, { ok: true });
        }
      } catch {}
      return send(res, 200, { ok: false });
    }
    // Watched to the end in the app's player: marked as watched in Plex (for the owner's account) or Jellyfin (their own).
    if (p === '/api/play/done' && m === 'POST') {
      const b = await readBody(req), sv = db.services.find(x => x.id === b.sid && isMS(x) && allowed(x)), key = String(b.key || '');
      if (!sv || !key) return send(res, 400, { error: 'Bad request' });
      // Watched in the app's player: it goes to their Refract history straight away (when they connected it).
      if (me.refract && me.refract.key && (me.refract.opts || {}).send !== false) playOf(sv, key).then(pl => pl && refractSend(me, REFRACT.create(me.refract.key), pl))
        .then(ok => { if (ok) save(); }).catch(() => {});
      try {
        if (isJF(sv)) {
          const names = partyNames(me), ju = ((await (await jfGet(sv, '/Users')).json()) || []).find(x => names.includes(String(x.Name || '').trim().toLowerCase()));
          if (ju) await jfGet(sv, `/Users/${ju.Id}/PlayedItems/${encodeURIComponent(key)}`, { method: 'POST' });
        } else if (me.role === 'admin') await fetch(`${sv.url.replace(/\/+$/, '')}/:/scrobble?identifier=com.plexapp.plugins.library&key=${encodeURIComponent(key)}`, { headers: { 'X-Plex-Token': sv.apiKey || '' }, signal: AbortSignal.timeout(8000) });
      } catch {}
      return send(res, 200, {});
    }
    // Offline: a short-lived link for the phone to fetch a movie or episode with (see offlineSource).
    if (p === '/api/offline' && m === 'POST') {
      const b = await readBody(req), sv = db.services.find(x => x.id === b.sid && isMS(x) && allowed(x)), q = String(b.q || '720');
      if (!sv || !b.key || !(q in OFF_Q)) return send(res, 400, { error: 'Pick a movie or episode on Plex or Jellyfin' });
      if (!(await offlineMay(me, sv, String(b.key)).catch(() => false))) return send(res, 403, { error: 'Saving to the phone is not available for this title on your profile' });
      for (const [k, v] of offTickets) if (v.exp < Date.now()) offTickets.delete(k);
      const t = crypto.randomBytes(24).toString('hex'), name = cut(String(b.title || 'Video') + (b.sub ? ' - ' + b.sub : ''), 120);
      offTickets.set(t, { uid: me.id, sid: sv.id, key: cut(String(b.key), 80), q, name, exp: Date.now() + 6 * 3600e3 });
      audit(me.name, 'Saved to the phone', name + (q === 'orig' ? ' (original)' : ` (${q}p)`));
      return send(res, 200, { url: '/api/offline/file/' + t, name, ext: q === 'orig' ? '' : 'mp4' });
    }
    // Watch together (see partyView).
    if (p === '/api/party/find' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, sv = db.services.find(x => x.id === q.get('sid') && isMS(x) && allowed(x)), term = String(q.get('q') || '').trim().slice(0, 80);
      if (!sv) return send(res, 404, { error: 'Not found' }); if (term.length < 2) return send(res, 200, { items: [] });
      let items = [];
      if (sv.type === 'plex') {
        const d = await plexGet(sv, '/hubs/search?limit=8&query=' + encodeURIComponent(term)).catch(() => ({}));
        for (const hub of ((d.MediaContainer || {}).Hub || [])) for (const x of hub.Metadata || []) if (['movie', 'episode', 'show'].includes(x.type))
          items.push({ key: String(x.ratingKey), kind: x.type === 'show' ? 'show' : x.type, title: x.type === 'episode' ? x.grandparentTitle : x.title, sub: x.type === 'episode' ? `S${pad2(x.parentIndex)}E${pad2(x.index)} ${x.title}` : String(x.year || ''), thumb: x.type === 'episode' ? x.grandparentThumb || x.thumb || '' : x.thumb || '' });
        grant(me, sv.id, items.map(x => x.thumb));
      } else {
        const d = await (await jfGet(sv, `/Items?Recursive=true&IncludeItemTypes=Movie,Episode,Series&Limit=16&searchTerm=${encodeURIComponent(term)}`)).json().catch(() => ({}));
        items = ((d || {}).Items || []).map(x => ({ key: x.Id, kind: x.Type === 'Episode' ? 'episode' : x.Type === 'Series' ? 'show' : 'movie', title: x.Type === 'Episode' ? x.SeriesName : x.Name,
          sub: x.Type === 'Episode' ? `S${pad2(x.ParentIndexNumber)}E${pad2(x.IndexNumber)} ${x.Name}` : String(x.ProductionYear || ''), thumb: x.Type === 'Episode' && x.SeriesId ? x.SeriesId : x.Id }));
      }
      return send(res, 200, { items: items.slice(0, 16).map(x => ({ ...x, title: cut(x.title, 120), sub: cut(x.sub, 120) })) });
    }
    if (p === '/api/party/people' && m === 'GET') {
      const sv = db.services.find(x => x.id === new URL(req.url, 'http://x').searchParams.get('sid') && isMS(x) && allowed(x)); if (!sv) return send(res, 404, { error: 'Not found' });
      return send(res, 200, { people: db.users.filter(u => u.id !== me.id && !u.kids && (u.role === 'admin' || !u.access || u.access.includes(sv.id))).map(u => ({ id: u.id, name: u.name })) });
    }
    if (p === '/api/party' && m === 'GET') {
      const mine = partyList().filter(x => partyOf(me, x) && (x.host === me.id || (x.invite || []).includes(me.id))).sort((a, b) => a.at - b.at);
      return send(res, 200, { parties: mine.map(x => ({ id: x.id, title: x.title, sub: x.sub, at: x.at, host: (db.users.find(u => u.id === x.host) || {}).name || '', mine: x.host === me.id })) });
    }
    if (p === '/api/party' && m === 'POST') {
      const b = await readBody(req), sv = db.services.find(x => x.id === b.sid && isMS(x) && allowed(x));
      if (!sv || !b.key || !b.title) return send(res, 400, { error: 'Pick a title on Plex or Jellyfin' });
      const at = Math.max(Date.now(), Math.min(Date.now() + 14 * 864e5, +b.at || Date.now()));
      const invite = [...new Set((Array.isArray(b.invite) ? b.invite : []).map(String))].filter(id => id !== me.id && db.users.some(u => u.id === id)).slice(0, 30);
      if (!invite.length) return send(res, 400, { error: 'Invite at least one person' });
      const x = { id: crypto.randomBytes(6).toString('hex'), host: me.id, sid: sv.id, key: cut(String(b.key), 80), kind: ['movie', 'episode', 'show'].includes(b.kind) ? b.kind : 'movie',
        title: cut(String(b.title), 120), sub: cut(String(b.sub || ''), 120), thumb: cut(String(b.thumb || ''), 300), at, invite, made: Date.now() };
      partyList().push(x); save();
      const when = at - Date.now() < 120000 ? 'now' : 'at ' + new Date(at).toTimeString().slice(0, 5);
      for (const id of invite) feed(id, 'party', `${me.name} invited you to watch ${x.title}`, `${x.sub ? x.sub + ', ' : ''}${when}. Open it to join.`, 'party:' + x.id);
      audit(me.name, 'Started a watch party', x.title);
      return send(res, 200, { id: x.id });
    }
    if ((r = p.match(/^\/api\/party\/([a-f0-9]{12})$/))) {
      const x = partyList().find(y => y.id === r[1]);
      if (!x || !partyOf(me, x)) return send(res, 404, { error: 'This watch party has ended' });
      if (m === 'GET') return send(res, 200, await partyView(x));
      if (m === 'DELETE' && (x.host === me.id || me.role === 'admin')) {
        db.parties = partyList().filter(y => y !== x); save();
        for (const id of x.invite || []) feed(id, 'party', `${x.title}: the watch party was called off`, '', '');
        return send(res, 200, {});
      }
    }
    if (p === '/api/torrent/add' && m === 'POST') {
      if (deny('add', 'add downloads')) return;
      const b = await readBody(req), s = tcOf(b.sid);
      const urls = (b.jid ? [(grabCache.get(b.jid) || {}).u] : String(b.url || '').split(/\r?\n/).map(x => x.trim())).filter(Boolean).slice(0, 50);
      const ok = u => /^magnet:\?/i.test(u) || (/^https?:\/\//i.test(u) && (b.jid || me.role === 'admin'));
      if (!s || !urls.length || !urls.every(ok)) return send(res, 400, { error: 'Paste magnet links, one per line (admins can also paste torrent web addresses)' });
      if (s.type !== 'qbittorrent') { await tclients.clientFor(s).add({ urls, category: cut(b.category), paused: !!b.paused }); return send(res, 200, {}); }
      const out = await qb(s, '/api/v2/torrents/add', { urls: urls.join('\n'), ...addOpts(b) });
      if (String(out).trim() === 'Fails.') return send(res, 400, { error: 'qBittorrent could not add that link' });
      return send(res, 200, {});
    }
    if (p === '/api/torrent/upload' && m === 'POST') {
      if (deny('add', 'add downloads')) return;
      const b = await readBody(req), s = tcOf(b.sid);
      const files = (Array.isArray(b.files) ? b.files : []).slice(0, 5).map(f => ({ name: cut(f.name || 'file.torrent', 120).replace(/[^\w.\- ]/g, '_'), buf: Buffer.from(String(f.data || ''), 'base64') }));
      if (!s || !files.length || !files.every(f => f.buf.length > 20 && f.buf.length < 2e6 && f.buf[0] === 0x64)) return send(res, 400, { error: 'Choose valid .torrent files (up to 5, each under 2 MB)' });
      if (s.type !== 'qbittorrent') await tclients.clientFor(s).add({ files, category: cut(b.category), paused: !!b.paused });
      else await qbUpload(s, addOpts(b), files);
      return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/vpn\/(\w+)$/))) {
      const s = svcOf(r[1], 'qbittorrent'); if (!s) return send(res, 404, { error: 'Not found' });
      const v = await vpnStatus(s);
      return send(res, 200, { vpn: v.vpn, conn: v.conn, ip: v.ip ? v.ip.replace(/\.\d+$/, '.x') : '' });
    }
    // Cinema: films newly in cinemas (India or the US) with their takings, and the box-office headlines.
    if (p === '/api/cinema/box' && m === 'GET') {
      if (me.kids) return send(res, 403, { error: 'Not on a kids profile.' });
      const region = new URL(req.url, 'http://x').searchParams.get('region') === 'us' ? 'us' : 'in';
      const sk = db.services.find(x => x.type === 'seerr' && allowed(x)), mine = (db.ottWatch || []).filter(w => w.uid === me.id && !w.done).map(w => w.tmdb);
      const extra = { seerr: sk && can('request') ? sk.id : '', watching: mine };
      if (DEMO) { const d = require('./lib/demo').cinemaBox(region); return send(res, 200, { ...d, films: await markHave(d.films, 'movie'), streamingNow: await markHave(d.streamingNow || [], 'movie'), ...extra }); }
      try { const [d, sn] = await Promise.all([cinema.boxOffice(region), cinema.streamingNow(region).catch(() => [])]);
        return send(res, 200, { ...d, films: await markHave(d.films, 'movie'), streamingNow: await markHave(sn, 'movie'), tmdb: !!listKeys().tmdb, ...extra }); } catch (e) { return send(res, 502, { error: e.message }); }
    }
    // The release tracker: "Tell me when it's streaming" for a film in cinemas (ottTick checks every 6 hours).
    if (p === '/api/cinema/watch' && m === 'POST') {
      if (me.kids) return send(res, 403, { error: 'Not on a kids profile.' });
      const b = await readBody(req), id = Math.round(+b.tmdb) || 0; if (id <= 0) return send(res, 400, { error: 'Which film?' });
      db.ottWatch = (db.ottWatch || []).filter(w => !(w.uid === me.id && w.tmdb === id));
      if (b.on) {
        if (db.ottWatch.filter(w => w.uid === me.id && !w.done).length >= 50) return send(res, 400, { error: 'You follow 50 films already' });
        db.ottWatch.push({ uid: me.id, tmdb: id, title: String(b.title || '').slice(0, 200), poster: /^https:\/\//.test(b.poster || '') ? String(b.poster).slice(0, 300) : '', region: b.region === 'us' ? 'us' : 'in', at: Date.now() });
      }
      save(); return send(res, 200, { on: !!b.on });
    }
    // Cinema: Bollywood and Hollywood news, and events and awards (with the films coming to cinemas soon).
    if (p === '/api/cinema/news' && m === 'GET') {
      if (me.kids) return send(res, 403, { error: 'Not on a kids profile.' });
      const t = new URL(req.url, 'http://x').searchParams.get('tab'), tab = ['bollywood', 'hollywood', 'events', 'stars'].includes(t) ? t : 'all';
      const stars = (db.personFollows || []).filter(f => f.uid === me.id).map(f => ({ id: f.id, name: f.name, photo: f.photo }));
      if (DEMO) { const d = require('./lib/demo').cinemaNews(tab, stars.map(x => x.name)); return send(res, 200, { ...d, stars }); }
      try { return send(res, 200, { ...(await cinema.news(tab, stars.map(x => x.name))), stars }); } catch (e) { return send(res, 502, { error: e.message }); }
    }
    // Finding an actor or director to follow from Film news.
    if (p === '/api/cinema/people' && m === 'GET') {
      if (me.kids) return send(res, 403, { error: 'Not on a kids profile.' });
      const q = String(new URL(req.url, 'http://x').searchParams.get('q') || '').trim().slice(0, 80); if (q.length < 2) return send(res, 200, []);
      if (DEMO) return send(res, 200, [{ id: 7001, name: 'Aarav Kapoor', photo: '', known: 'Monsoon Express' }, { id: 7002, name: 'Meera Sethi', photo: '', known: 'Kesariya Nights' }].filter(x => x.name.toLowerCase().includes(q.toLowerCase())));
      if (!listKeys().tmdb) return send(res, 400, { error: 'Add a TMDB key in Settings → Lists first' });
      try { const d = await lists.raw('/search/person', { query: q, include_adult: 'false' });
        return send(res, 200, ((d && d.results) || []).slice(0, 8).map(x => ({ id: x.id, name: x.name, photo: x.profile_path ? 'https://image.tmdb.org/t/p/w185' + x.profile_path : '', known: (x.known_for || []).map(k => k.title || k.name).filter(Boolean).slice(0, 2).join(', ') }))); }
      catch (e) { return send(res, 502, { error: e.message }); }
    }
    if (p === '/api/discover' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams;
      try { const l = await lists.list(q.get('src'), q.get('list'), q.get('kind')); return send(res, 200, await markHave(Array.isArray(l) ? l : [], q.get('kind'))); }
      catch (e) { if (e.status) return send(res, e.status, { error: e.message }); throw e; }
    }
    if (p === '/api/seerr/search' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, s = svcOf(q.get('sid'), 'seerr');
      if (!s) return send(res, 404, { error: 'Pick a Seerr service' });
      const d = await swr('seerr:' + s.id + ':' + String(q.get('term') || '').trim().toLowerCase(), 600000, 600000, () => call(s, '/api/v1/search?page=1&language=en&query=' + encodeURIComponent(q.get('term') || '')));
      if (!d || !Array.isArray(d.results)) throw new Error('Seerr gave an unexpected reply: ' + JSON.stringify(d).slice(0, 160));
      const kind = x => x.mediaType || (x.firstAirDate || x.name ? 'tv' : x.releaseDate || x.title ? 'movie' : '');
      return send(res, 200, d.results.filter(x => ['movie', 'tv'].includes(kind(x))).slice(0, 20).map(x => ({
        mediaType: kind(x), id: x.id, title: x.title || x.name, year: String(x.releaseDate || x.firstAirDate || '').slice(0, 4), overview: x.overview,
        poster: x.posterPath ? 'https://image.tmdb.org/t/p/w342' + x.posterPath : '', status: (x.mediaInfo || {}).status || 0 })));
    }
    // A request can carry the choices made when asking (quality, folder, monitoring, when a movie counts as available).
    // Quality and folder go to Seerr; monitoring and availability are set in Sonarr or Radarr once Seerr added it.
    const seerrAdd = async (s, x) => {
      const o = x.opts || {};
      const r = await call(s, '/api/v1/request', { method: 'POST',
        body: JSON.stringify({ mediaType: x.mediaType, mediaId: +x.mediaId, ...(x.mediaType === 'tv' ? { seasons: x.seasons && x.seasons.length ? x.seasons : 'all' } : {}),
          ...(o.serverId != null ? { serverId: o.serverId } : {}), ...(o.profileId ? { profileId: o.profileId } : {}), ...(o.rootFolder ? { rootFolder: o.rootFolder } : {}) }) });
      if (o.monitor != null || o.minAvail) applyArrOpts(x).catch(() => {});
      return r;
    };
    const researchRequest = async x => {
      const kind = x.mediaType === 'movie' ? 'radarr' : 'sonarr';
      for (const sv of db.services.filter(y => y.type === kind)) try {
        const cmd = b => ext(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify(b) });
        if (kind === 'radarr') { const l = await ext(sv, '/api/v3/movie?tmdbId=' + encodeURIComponent(x.mediaId)); if (Array.isArray(l) && l[0]) { await cmd({ name: 'MoviesSearch', movieIds: [l[0].id] }); return 'Searching again in ' + sv.name; } }
        else { const l = await ext(sv, '/api/v3/series'), sr = (Array.isArray(l) ? l : []).find(y => y.tmdbId && y.tmdbId === +x.mediaId) || (Array.isArray(l) ? l : []).find(y => String(y.title).toLowerCase() === String(x.title).toLowerCase());
          if (sr) { await cmd({ name: 'SeriesSearch', seriesId: sr.id }); return 'Searching again in ' + sv.name; } }
      } catch {}
      return '';
    };
    // Asking for a movie or show, as the person signed in: their request limit and space limit apply, and an admin's
    // approval unless they may approve their own. Used by the Request buttons and by watchlists that request by themselves.
    const limitHit = async () => {
      { const lt = limitText(me, 'tv'); if (lt) return [429, { error: lt, limit: true }]; }
      if (me.role !== 'admin' && me.dataLimit > 0) {
        const sp = await usedSpace(me).catch(() => null);
        if (sp && sp.bytes >= me.dataLimit * 1e9) return [429, { error: `What you asked for already takes ${gbText(sp.bytes)} of the ${me.dataLimit} GB an admin gave you. Ask an admin for more space.` }];
      }
      return null;
    };
    // One episode of a show that is already in Sonarr: it is monitored and searched for. People need no Sonarr access for this.
    if (p === '/api/requests/episode' && m === 'POST') {
      if (deny('request', 'make requests')) return;
      const b = await readBody(req), tmdb = Math.round(+b.tmdb), se = Math.round(+b.season), ep = Math.round(+b.episode);
      if (!(tmdb > 0) || !(se >= 0) || !(ep > 0)) return send(res, 400, { error: 'Bad request' });
      const idx = await libIndex(), e = idx.tv.get(tmdb), sv = e && db.services.find(x => x.id === e.sid);
      if (!sv) return send(res, 404, { error: 'This show is not in Sonarr yet. Ask for the show (or its season) first.' });
      const eps = await arrGet(sv, `/api/v3/episode?seriesId=${e.id}`).catch(() => null), x0 = (Array.isArray(eps) ? eps : []).find(y => y.seasonNumber === se && y.episodeNumber === ep);
      if (!x0) return send(res, 404, { error: 'Sonarr does not know that episode.' });
      if (x0.hasFile) return send(res, 400, { error: 'That episode is already here.' });
      if (db.requests.some(r => r.episode && r.episode.id === x0.id && r.sid === sv.id && ['pending', 'approved'].includes(r.status) && r.stage !== 'available')) return send(res, 400, { error: 'That episode is already asked for.' });
      const hit = await limitHit(); if (hit) return send(res, ...hit);
      const sr = await arrGet(sv, `/api/v3/series/${e.id}`).catch(() => ({})), code = `S${String(se).padStart(2, '0')}E${String(ep).padStart(2, '0')}`;
      const x = { id: uid(), sid: sv.id, uid: me.id, user: me.name, mediaType: 'tv', mediaId: tmdb, title: cut(`${sr.title || b.title || 'Episode'} ${code}`, 200), year: String(sr.year || '').slice(0, 4),
        poster: cut(b.poster || (((sr.images || []).find(i => i.coverType === 'poster') || {}).remoteUrl) || '', 300), status: 'pending', at: Date.now(),
        episode: { series: e.id, id: x0.id, season: se, num: ep, name: cut(x0.title, 120) } };
      if (me.role === 'admin' || me.autoApprove) { await episodeAdd(sv, x); x.status = 'approved'; x.stage = 'approved'; }
      else { feed('@admins', 'request', 'New request', `${me.name} asked for ${x.title}`, 'requests', x.id); notify('requests', 'New request', `${me.name} requested ${x.title}`).catch(() => {}); }
      db.requests.push(x); save(); audit(me.name, x.status === 'approved' && me.role !== 'admin' ? 'Requested (auto-approved)' : 'Requested', x.title);
      return send(res, 200, x);
    }
    // The episodes of a show in the library, for asking for one of them from the title page.
    if (p === '/api/title/episodes' && m === 'GET') {
      const tmdb = Math.round(+new URL(req.url, 'http://x').searchParams.get('id')), idx = await libIndex(), e = idx.tv.get(tmdb), sv = e && db.services.find(x => x.id === e.sid);
      if (!sv) return send(res, 404, { error: 'Not in the library' });
      const eps = await arrGet(sv, `/api/v3/episode?seriesId=${e.id}`), now = Date.now();
      const asked = new Set(db.requests.filter(r => r.episode && r.sid === sv.id && r.status !== 'declined' && r.stage !== 'available').map(r => r.episode.id));
      return send(res, 200, (Array.isArray(eps) ? eps : []).filter(y => y.seasonNumber > 0).map(y => { const dt = y.airDateUtc || y.airDate || '';
        return { season: y.seasonNumber, num: y.episodeNumber, title: cut(y.title, 120), date: dt, aired: !!dt && Date.parse(dt) <= now, has: !!y.hasFile, monitored: !!y.monitored, asked: asked.has(y.id) }; })
        .sort((a, b) => a.season - b.season || a.num - b.num));
    }
    // Before sending a request: about how big it will be, whether it goes through without an admin, and what is left of the person's limits.
    if (p === '/api/request/estimate' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, type = q.get('type') === 'tv' ? 'tv' : 'movie', id = Math.round(+q.get('id'));
      const s = db.services.filter(allowed).find(x => x.type === 'seerr'); if (!s || !(id > 0)) return send(res, 400, { error: 'Bad request' });
      const seasons = String(q.get('seasons') || '').split(',').map(Number).filter(n => Number.isInteger(n) && n > 0);
      const e = await sizeEstimate(s, type, id, seasons, +q.get('profileId') || 0);
      const rule = me.role === 'admin' || me.autoApprove ? null : reqRuleFor(me, e), lim = me.reqLimit;
      const left = me.role !== 'admin' && lim && lim.n > 0 ? Math.max(0, lim.n - db.requests.filter(r => r.uid === me.id && r.status !== 'declined' && r.at > Date.now() - lim.days * DAY).length) : null;
      let space = null; if (me.role !== 'admin' && me.dataLimit > 0) { const sp = await usedSpace(me).catch(() => null); space = { used: sp ? sp.bytes : 0, limit: me.dataLimit * 1e9 }; }
      return send(res, 200, { bytes: e.bytes, minutes: e.minutes, episodes: e.episodes, quality: e.quality, approve: me.role === 'admin' || me.autoApprove ? 'you' : rule ? 'rule' : 'admin', rule: rule ? rule.name || '' : '', left, days: lim && lim.n > 0 ? lim.days : null, space });
    }
    // What can be chosen when asking for something: Seerr's Sonarr or Radarr servers, their quality profiles and folders.
    if (p === '/api/request/options' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, s = svcOf(q.get('sid'), 'seerr') || db.services.filter(allowed).find(x => x.type === 'seerr');
      const kind = q.get('type') === 'tv' ? 'sonarr' : 'radarr';
      if (!s) return send(res, 404, { error: 'Requests need Seerr' });
      if (me.role !== 'admin' && !can('add')) return send(res, 200, { choose: false });
      const servers = (await call(s, `/api/v1/service/${kind}`).catch(() => [])) || [];
      const list = (Array.isArray(servers) ? servers : []).filter(x => !x.is4k).concat((Array.isArray(servers) ? servers : []).filter(x => x.is4k));
      const out = [];
      for (const sv of list.slice(0, 4)) { try {
        const d = await call(s, `/api/v1/service/${kind}/${sv.id}`);
        out.push({ id: sv.id, name: cut(sv.name, 60) + (sv.is4k ? ' (4K)' : ''), isDefault: !!sv.isDefault && !sv.is4k,
          profiles: (d.profiles || []).map(x => ({ id: x.id, name: cut(x.name, 60) })), folders: (d.rootFolders || []).map(x => ({ path: x.path, free: +x.freeSpace || 0 })),
          profileId: (d.server || sv).activeProfileId || 0, folder: (d.server || sv).activeDirectory || '', minAvail: (d.server || sv).minimumAvailability || 'released' });
      } catch {} }
      return send(res, 200, { choose: true, kind, servers: out });
    }
    const makeRequest = async b => {
      const s = svcOf(b.sid, 'seerr') || (b.sid ? null : db.services.filter(allowed).find(x => x.type === 'seerr'));
      if (!s || !+b.mediaId || !['movie', 'tv'].includes(b.mediaType)) return [400, { error: 'Bad request' }];
      // Already asked for by someone and still open: this counts as a vote for it (and the asker is not charged).
      if (votingOf().on) {
        const had = db.requests.find(r => VOTES.isOpen(r) && r.mediaType === b.mediaType && +r.mediaId === +b.mediaId), before = had ? VOTES.wantsOf(had) : 0;
        const j = VOTES.joinOpen(db.requests, b, me.id);
        if (j) {
          if (VOTES.wantsOf(j) > before) { audit(me.name, 'Voted for a request', j.title); if (j.status === 'pending') feed('@admins', 'request', 'Another vote', `${me.name} wants ${j.title} too (${VOTES.wantsOf(j)} people)`, 'requests', j.id); }
          await voteApprove(j, seerrAdd); save();
          return [200, { ...VOTES.view(j, me, me.role === 'admin'), joined: true }];
        }
      }
      { const lt = limitText(me, b.mediaType); if (lt) return [429, { error: lt, limit: true }]; }
      if (me.role !== 'admin' && me.dataLimit > 0) {
        const sp = await usedSpace(me).catch(() => null);
        if (sp && sp.bytes >= me.dataLimit * 1e9) return [429, { error: `What you asked for already takes ${gbText(sp.bytes)} of the ${me.dataLimit} GB an admin gave you. Ask an admin for more space.` }];
      }
      const seasons = b.mediaType === 'tv' && Array.isArray(b.seasons) ? [...new Set(b.seasons.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 200))].slice(0, 100) : [];
      const MON_TV = ['all', 'future', 'missing', 'existing', 'pilot', 'firstSeason', 'lastSeason', 'none'], AVAIL = ['announced', 'inCinemas', 'released'], bo = b.opts || {};
      const opts = (me.role === 'admin' || can('add')) && b.opts ? Object.fromEntries(Object.entries({
        serverId: Number.isInteger(+bo.serverId) && bo.serverId !== '' && bo.serverId != null ? +bo.serverId : undefined, profileId: +bo.profileId > 0 ? +bo.profileId : undefined,
        rootFolder: typeof bo.rootFolder === 'string' && /^\//.test(bo.rootFolder) ? cut(bo.rootFolder, 300) : undefined,
        monitor: b.mediaType === 'tv' ? (MON_TV.includes(bo.monitor) ? bo.monitor : undefined) : (typeof bo.monitor === 'boolean' ? bo.monitor : undefined),
        minAvail: b.mediaType === 'movie' && AVAIL.includes(bo.minAvail) ? bo.minAvail : undefined }).filter(([, v]) => v !== undefined)) : null;
      const x = { id: uid(), sid: s.id, uid: me.id, user: me.name, mediaType: b.mediaType, mediaId: +b.mediaId, title: String(b.title || '').slice(0, 200), ...(opts && Object.keys(opts).length ? { opts } : {}),
        year: String(b.year || '').slice(0, 4), poster: String(b.poster || '').slice(0, 300), status: 'pending', at: Date.now(), ...(seasons.length ? { seasons } : {}), ...(b.via ? { via: b.via } : {}) };
      let rule = null;
      if (me.role !== 'admin') { const e = await sizeEstimate(s, x.mediaType, x.mediaId, seasons, opts && opts.profileId).catch(() => null); if (e) x.est = e.bytes; if (!me.autoApprove) { rule = reqRuleFor(me, e); if (rule) x.rule = cut(rule.name || 'a rule', 60); } }
      if (me.role === 'admin' || me.autoApprove || rule) { const sr = await seerrAdd(s, x); x.seerrId = sr && sr.id; x.status = 'approved'; x.stage = 'approved'; }
      else { feed('@admins', 'request', 'New request', `${me.name} asked for ${x.title}${b.via === 'watchlist' ? ' (from their watchlist)' : ''}${x.est ? ' (about ' + gbText(x.est) + ')' : ''}`, 'requests', x.id); notify('requests', 'New request', `${me.name} requested ${x.title}`).catch(() => {}); }
      seerrMedia.t = 0; db.requests.push(x); save(); audit(me.name, me.role !== 'admin' && (me.autoApprove || rule) ? 'Requested (auto-approved' + (rule ? ' by rule ' + x.rule : '') + ')' : 'Requested', x.title + (b.via === 'watchlist' ? ' (watchlist)' : ''));
      return [200, x];
    };
    if (p === '/api/requests' && m === 'POST') {
      if (deny('request', 'make requests')) return;
      const [code, body] = await makeRequest(await readBody(req));
      return send(res, code, body);
    }
    // ---------- Lists you follow (see followSync) ----------
    if (p === '/api/follows' && m === 'GET') {
      const l = followList().filter(f => f.uid === me.id || me.role === 'admin');
      return send(res, 200, { follows: l.map(f => ({ id: f.id, url: f.url, kind: f.kind, name: f.name || '', perWeek: f.perWeek, off: !!f.off, mine: f.uid === me.id, who: (db.users.find(u => u.id === f.uid) || {}).name || '',
        count: f.count || 0, last: f.last || 0, error: f.error || '', week: db.requests.filter(x => x.list === f.id && x.at > Date.now() - 7 * 864e5).length,
        recent: db.requests.filter(x => x.list === f.id).slice(-5).reverse().map(x => ({ title: x.title, at: x.at, status: x.stage || x.status })) })) });
    }
    if (p === '/api/follows' && m === 'POST') {
      if (deny('request', 'make requests')) return;
      const b = await readBody(req), k = followKind(b.url);
      if (!k) return send(res, 400, { error: 'Paste the address of an IMDb list or watchlist, a Letterboxd list or watchlist, or a Trakt list or watchlist' });
      if (!db.services.some(x => x.type === 'seerr' && allowed(x))) return send(res, 400, { error: 'Following a list needs Seerr' });
      if (k.kind === 'trakt' && !listKeys().trakt) return send(res, 400, { error: 'A Trakt list needs a Trakt client ID under Settings → Discover lists' });
      if (followList().filter(f => f.uid === me.id).length >= 20) return send(res, 400, { error: 'You follow 20 lists already' });
      if (followList().some(f => f.uid === me.id && f.url === k.url)) return send(res, 400, { error: 'You follow that list already' });
      const f = { id: uid(), uid: me.id, ...k, perWeek: Math.min(50, Math.max(1, Math.round(+b.perWeek) || 5)), fromNow: b.fromNow !== false, seen: [], added: Date.now() };
      followList().push(f); save(); audit(me.name, 'Followed a list', f.url);
      await followSync(f, true);
      return send(res, 200, { id: f.id, name: f.name || '', count: f.count || 0, error: f.error || '' });
    }
    if ((r = p.match(/^\/api\/follows\/([a-f0-9]{12})(\/sync)?$/))) {
      const f = followList().find(x => x.id === r[1] && (x.uid === me.id || me.role === 'admin')); if (!f) return send(res, 404, { error: 'Not found' });
      if (r[2] && m === 'POST') { await followSync(f, true); return send(res, 200, { count: f.count || 0, error: f.error || '' }); }
      if (!r[2] && m === 'PUT') { const b = await readBody(req); if ('perWeek' in b) f.perWeek = Math.min(50, Math.max(1, Math.round(+b.perWeek) || 5)); if ('off' in b) f.off = !!b.off; save(); return send(res, 200, {}); }
      if (!r[2] && m === 'DELETE') { db.follows = followList().filter(x => x !== f); save(); audit(me.name, 'Stopped following a list', f.url); return send(res, 200, {}); }
    }
    // ---------- Watchlist: what each person wants to watch. They hear when it lands in the library. ----------
    const wlOf = () => (db.watchlist || []).filter(w => w.uid === me.id);
    const wlState = async l => {
      const idx = await libIndex().catch(() => null);
      return l.map(w => { const e = idx && idx[w.type].get(w.id), rq = db.requests.filter(r => r.mediaType === w.type && +r.mediaId === w.id && r.uid === w.uid).pop();
        return { ...w, inLib: !!(e && e.size > 0), wanted: !!e && !(e.size > 0), request: rq ? (rq.stage || rq.status) : '' }; });
    };
    if (p === '/api/watchlist' && m === 'GET') return send(res, 200, { auto: !!(db.settings.watchlist || {}).auto, items: await wlState(wlOf().sort((a, b) => b.added - a.added)) });
    if (p === '/api/watchlist' && m === 'POST') {
      const b = await readBody(req), type = b.type === 'tv' ? 'tv' : 'movie', id = Math.round(+b.id);
      if (!(id > 0)) return send(res, 400, { error: 'Bad request' });
      db.watchlist = db.watchlist || [];
      if (wlOf().length >= 500) return send(res, 400, { error: 'Your watchlist is full (500). Remove some first.' });
      let w = db.watchlist.find(x => x.uid === me.id && x.type === type && x.id === id), req2 = null;
      if (!w) {
        const idx = await libIndex().catch(() => null), e = idx && idx[type].get(id);
        w = { uid: me.id, type, id, title: String(b.title || '').slice(0, 200), year: String(b.year || '').slice(0, 4), poster: String(b.poster || '').slice(0, 400), added: Date.now(), ...(e && e.size > 0 ? { told: Date.now() } : {}) };
        db.watchlist.push(w); save();
        // Ask for it straight away when the admin turned that on, it is not in the library yet, and nobody asked already.
        if ((db.settings.watchlist || {}).auto && !e && can('request') && !db.requests.some(r => r.mediaType === type && +r.mediaId === id && r.status !== 'declined')) {
          const [code, body] = await makeRequest({ mediaType: type, mediaId: id, title: w.title, year: w.year, poster: w.poster, via: 'watchlist' });
          req2 = code === 200 ? body.status : { error: body.error };
        }
      }
      return send(res, 200, { ok: true, requested: req2, items: await wlState(wlOf().sort((a, b) => b.added - a.added)) });
    }
    if ((r = p.match(/^\/api\/watchlist\/(movie|tv)\/(\d+)$/)) && m === 'DELETE') {
      db.watchlist = (db.watchlist || []).filter(w => !(w.uid === me.id && w.type === r[1] && w.id === +r[2])); save();
      return send(res, 200, { ok: true });
    }
    if (p === '/api/seerr/tv' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, sv = svcOf(q.get('sid'), 'seerr'); if (!sv || !+q.get('id')) return send(res, 404, { error: 'Not found' });
      const d = await call(sv, '/api/v1/tv/' + +q.get('id'));
      return send(res, 200, { seasons: ((d && d.seasons) || []).filter(x => x.seasonNumber > 0).map(x => ({ n: x.seasonNumber, episodes: x.episodeCount || 0 })) });
    }
    // Small cards for "More like this" and a person's filmography. Seerr uses camelCase, TMDB snake_case.
    const tmdbImg = (x, w) => !x ? '' : DEMO && /^data:image\/svg\+xml,/.test(x) ? x : /^https?:\/\//.test(x) ? String(x).slice(0, 600) : /^\/[\w./-]+$/.test(x) ? 'https://image.tmdb.org/t/p/' + w + x : '';
    const mediaCard = (x, idx, kind) => {
      const pk = (a, b) => x[a] != null ? x[a] : x[b], type = kind || x.mediaType || x.media_type, id = Math.round(+x.id);
      if (!['movie', 'tv'].includes(type) || !(id > 0) || !(x.title || x.name)) return null;
      const date = String(pk('releaseDate', 'release_date') || pk('firstAirDate', 'first_air_date') || ''), inLib = idx && idx[type].get(id);
      return { type, id, title: cut(x.title || x.name, 200), year: date.slice(0, 4), date: date.slice(0, 10), poster: tmdbImg(pk('posterPath', 'poster_path'), 'w342'),
        rating: Math.round((+pk('voteAverage', 'vote_average') || 0) * 10) / 10, votes: +pk('voteCount', 'vote_count') || 0,
        available: +((x.mediaInfo || {}).status) || 0, inLib: !!inLib };
    };
    // One person and all they were in, newest first. From Seerr, or from TMDB when there is no Seerr.
    if (p === '/api/person' && m === 'GET') {
      const id = Math.round(+new URL(req.url, 'http://x').searchParams.get('id'));
      if (!(id > 0)) return send(res, 400, { error: 'Bad request' });
      const sv = db.services.filter(allowed).find(x => x.type === 'seerr');
      // Kept for an hour (and used while a newer copy is fetched, for up to a day): Seerr and TMDB take seconds for a
      // busy person, and this made every visit to a filmography slow.
      const got = await swr('person:' + (sv ? sv.id : 'tmdb') + ':' + id, 3600e3, 86400e3, async () => {
        let d = null, cr = null;
        if (sv) [d, cr] = await Promise.all([call(sv, `/api/v1/person/${id}`).catch(() => null), call(sv, `/api/v1/person/${id}/combined_credits`).catch(() => null)]);
        if ((!d || !d.name) && listKeys().tmdb) { d = await lists.person(id).catch(() => null); cr = d && d.combined_credits; }
        if (!d || !d.name) throw Object.assign(new Error('not found'), { nf: true });
        return { d, cr };
      }).catch(() => null);
      const d = got && got.d, cr = got && got.cr;
      if (!d || !d.name) return send(res, 404, { error: sv ? 'Seerr does not know this person.' : 'This page needs Seerr, or a TMDB key under Settings → Discover lists.' });
      const pk = (a, b) => d[a] != null ? d[a] : d[b], idx = await libIndex().catch(() => null), seen = new Map();
      for (const [list, crew] of [[(cr && cr.cast) || [], false], [(cr && cr.crew) || [], true]]) for (const x of Array.isArray(list) ? list : []) {
        const c = mediaCard(x, idx); if (!c || !kidCard(idx, c)) continue;
        const role = cut(crew ? x.job : x.character, 120), k = c.type + ':' + c.id, e = seen.get(k);
        if (e) { if (role && !e.role.includes(role) && e.role.length < 160) e.role += (e.role ? ', ' : '') + role; continue; }
        // How much this credit counts toward "Known for": how many people rated it, less for a guest spot in a few
        // episodes of a show, for playing themselves, or for talk, news and reality shows.
        const pk2 = (a, b) => x[a] != null ? x[a] : x[b], eps = +pk2('episodeCount', 'episode_count') || 0, genres = pk2('genreIds', 'genre_ids') || [];
        const self = !crew && /\b(self|himself|herself|themselves|narrator|host|guest)\b/i.test(x.character || '');
        const minor = crew ? !/^(Director|Screenplay|Writer|Creator|Novel|Producer|Executive Producer|Original Music Composer)$/.test(x.job || '') : false;
        const score = (+pk2('voteCount', 'vote_count') || 0) * (self ? 0.05 : 1) * (minor ? 0.1 : 1) * (c.type === 'tv' && eps > 0 && eps < 3 ? 0.15 : 1) * ([10767, 10763, 10764].some(g => genres.includes(g)) ? 0.05 : 1) + (+x.popularity || 0);
        seen.set(k, { ...c, role, crew, score, isCast: !crew, low: self || [10767, 10763, 10764].some(g => genres.includes(g)) });
      }
      // "Known for": their best-known titles, roles they played first (a director's or writer's own work when that is
      // what they are known for).
      const dept = String(pk('knownForDepartment', 'known_for_department') || 'Acting'), all = [...seen.values()];
      const out = all.filter(x => x.date && x.date <= new Date().toISOString().slice(0, 10) && (dept === 'Acting' ? x.isCast : true)), real = out.filter(x => !x.low);
      const pool = real.length >= 4 ? real : out;
      const knownFor = (pool.length >= 4 ? pool : all).slice().sort((a, b) => b.score - a.score).slice(0, 20).map(x => x.type + ':' + x.id);
      const credits = all.sort((a, b) => (b.date || '9999').localeCompare(a.date || '9999') || b.votes - a.votes).slice(0, 400).map(({ votes, score, isCast, low, ...x }) => x);
      return send(res, 200, { id, name: cut(d.name, 120), photo: tmdbImg(pk('profilePath', 'profile_path'), 'h632'), bio: cut(d.biography, 6000),
        born: String(d.birthday || '').slice(0, 10), died: String(d.deathday || '').slice(0, 10), place: cut(pk('placeOfBirth', 'place_of_birth'), 160),
        known: cut(pk('knownForDepartment', 'known_for_department'), 60), seerr: sv ? sv.id : '', knownFor, credits,
        follow: (f => f ? { on: true, auto: !!f.auto } : { on: false, auto: false })((db.personFollows || []).find(f => f.uid === me.id && f.id === id)) });
    }
    // ---------- For you: "Because you watched …" from what this person watched (Jellyfin, or Plex through Tautulli),
    // or else from what they asked for and put on their watchlist. Kept for six hours per person.
    // "Not interested": that title is not suggested to this person again.
    // ---------- Surprise me: something from the library this person has not watched, leaning to what they like.
    if (p === '/api/surprise' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams;
      const ageCap = paAgeOf(me);   // the Plex access profile's age level of this person (Kids, Teenager …)
      const lib = (await libTitles().catch(() => [])).filter(x => kidsOk(me, x.cert) && (ageCap >= 18 || PA.ageOf(x.cert) <= ageCap) && db.services.some(sv => sv.id === x.sid && allowed(sv)));
      if (!lib.length) return send(res, 404, { error: 'Nothing in the library to pick from yet' });
      const seen = await seenSet(me, lib).catch(() => new Set(Object.keys(me.seen || {})));
      const f = { kind: ['movie', 'tv'].includes(q.get('kind')) ? q.get('kind') : 'any', max: Math.min(600, Math.max(0, +q.get('max') || 0)), mood: SURP.MOODS[q.get('mood')] ? q.get('mood') : '', family: q.get('family') === '1' };
      const { picks, pool } = SURP.pick(lib, seen, f, 3);
      return send(res, 200, { pool, seen: seen.size, picks: picks.map(x => ({ type: x.tv ? 'tv' : 'movie', id: x.tmdb, sid: x.sid, lid: x.id, title: x.title, year: x.year, poster: x.poster, fanart: x.fanart,
        overview: x.overview, runtime: x.runtime, genres: x.genres, rating: x.rating, cert: x.cert, seasons: x.seasons })) });
    }
    // ---------- What someone watched elsewhere: Letterboxd or Netflix exports, or their connected Trakt account.
    if (p === '/api/me/history' && m === 'GET') return send(res, 200, { count: Object.keys(me.seen || {}).length, last: me.seenImport || null, trakt: !!(me.trakt && me.trakt.token), refract: !!(me.refract && me.refract.key) });
    if (p === '/api/me/history' && m === 'DELETE') { delete me.seen; delete me.seenImport; seenCache.delete(me.id); save(); return send(res, 200, { count: 0 }); }
    if (p === '/api/me/history' && m === 'POST') {
      const b = await readBody(req, 12e6), now = Date.now(); let items = [], kind = '';
      if (b.source === 'refract') {
        if (!(me.refract && me.refract.key)) return send(res, 400, { error: 'Connect Refract first (Settings, Account, Trakt, Letterboxd and Refract).' });
        let got; try { got = await REFRACT.create(me.refract.key).history(); } catch (e) { return send(res, 502, { error: e.message }); }
        kind = 'refract'; items = [...got].map(key => ({ key }));
      } else if (b.source === 'trakt') {
        if (!(me.trakt && me.trakt.token)) return send(res, 400, { error: 'Connect Trakt first (Profile, Trakt and Letterboxd).' });
        const [mv, sh] = await Promise.all([traktCall(me, 'GET', '/sync/watched/movies').catch(() => []), traktCall(me, 'GET', '/sync/watched/shows').catch(() => [])]);
        kind = 'trakt';
        for (const x of mv || []) { const id = +(((x.movie || {}).ids) || {}).tmdb; if (id) items.push({ key: 'movie:' + id }); }
        for (const x of sh || []) { const id = +(((x.show || {}).ids) || {}).tmdb; if (id) items.push({ key: 'tv:' + id }); }
      } else {
        const r0 = HIST.parse(String(b.csv || '')); kind = r0.kind;
        if (!kind) return send(res, 400, { error: 'That file is not one this knows. Use watched.csv or diary.csv from Letterboxd, or NetflixViewingHistory.csv from Netflix.' });
        items = r0.items;
      }
      // Names become TMDB numbers: the library first, then Seerr's search (up to 400, a few at a time).
      const lib = await libTitles().catch(() => []), sk = db.services.find(x => x.type === 'seerr' && x.url && x.apiKey);
      let found = 0, asked = 0; const add = k => { found++; if (!me.seen) me.seen = {}; if (!me.seen[k]) me.seen[k] = now; };
      const left = [];
      for (const it of items) { if (it.key) { add(it.key); continue; } const x = HIST.matchLib(it, lib); if (x) add((x.tv ? 'tv:' : 'movie:') + x.tmdb); else left.push(it); }
      if (sk) for (let i = 0; i < Math.min(left.length, 400); i += 4) await Promise.all(left.slice(i, i + 4).map(async it => { asked++; try {
        const d = await arrGet(sk, '/api/v1/search?query=' + encodeURIComponent(it.title) + '&page=1');
        const hit = (d.results || []).find(r => (r.mediaType === 'movie' || r.mediaType === 'tv') && (!it.type || r.mediaType === it.type) && HIST.norm(r.title || r.name) === HIST.norm(it.title)
          && (!it.year || Math.abs(+String(r.releaseDate || r.firstAirDate || '').slice(0, 4) - it.year) <= 1));
        if (hit) add(hit.mediaType + ':' + hit.id);
      } catch {} }));
      const keys = Object.keys(me.seen || {}); if (keys.length > 20000) for (const k of keys.slice(0, keys.length - 20000)) delete me.seen[k];
      me.seenImport = { at: now, kind, titles: items.length, found }; seenCache.delete(me.id); if (mon.forYou) delete mon.forYou[me.id];
      save(); audit(me.name, 'Brought in watch history', `${kind}: ${found} of ${items.length}`);
      return send(res, 200, { kind, titles: items.length, found, notFound: Math.max(0, items.length - found), count: Object.keys(me.seen || {}).length, searched: asked, more: Math.max(0, left.length - 400) });
    }
    // ---------- People you follow (actors and directors).
    if (p === '/api/people/follows' && m === 'GET') return send(res, 200, (db.personFollows || []).filter(f => f.uid === me.id).map(({ told, uid: _u, ...f }) => f));
    if ((r = p.match(/^\/api\/people\/(\d+)\/follow$/)) && (m === 'POST' || m === 'DELETE')) {
      const id = +r[1], l = db.personFollows || (db.personFollows = []), i = l.findIndex(f => f.uid === me.id && f.id === id);
      if (m === 'DELETE') { if (i >= 0) { audit(me.name, 'Stopped following', l[i].name); l.splice(i, 1); save(); } return send(res, 200, { following: false }); }
      const b = await readBody(req), auto = !!b.auto && can('request');
      if (i >= 0) { l[i].auto = auto; save(); return send(res, 200, { following: true, auto }); }
      if (l.filter(f => f.uid === me.id).length >= 100) return send(res, 400, { error: 'You follow 100 people already' });
      const f = { uid: me.id, id, name: cut(String(b.name || 'Someone'), 120), photo: cut(String(b.photo || ''), 300), auto, at: Date.now() };
      // What they were already in is not news: noted now (or on the next check when it cannot be looked up yet).
      try { f.told = (await personCredits(id)).map(c => c.type + ':' + c.id); } catch {}
      l.push(f); save(); audit(me.name, 'Followed', f.name);
      return send(res, 200, { following: true, auto });
    }
    if (p === '/api/foryou/hide' && m === 'POST') {
      const b = await readBody(req), k = (b.type === 'tv' ? 'tv' : 'movie') + ':' + Math.round(+b.id);
      if (!(+b.id > 0)) return send(res, 400, { error: 'Bad request' });
      me.notInto = [...new Set([...(me.notInto || []), k])].slice(-300); save();
      if (mon.forYou && mon.forYou[me.id]) for (const row of mon.forYou[me.id].v.rows) row.items = row.items.filter(x => x.type + ':' + x.id !== k);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/foryou' && m === 'GET') {
      mon.forYou = mon.forYou || {};
      const hit = mon.forYou[me.id]; if (hit && Date.now() - hit.at < 6 * 3600e3 && !new URL(req.url, 'http://x').searchParams.get('fresh')) return send(res, 200, hit.v);
      const names = [me.name, me.plex && me.plex.name, me.plexName].filter(Boolean).map(x => String(x).trim().toLowerCase());
      const seeds = [], add = (type, id, title, source) => { if (id > 0 && ['movie', 'tv'].includes(type) && !seeds.some(x => x.type === type && x.id === id)) seeds.push({ type, id, title, source }); };
      // What they brought in from Letterboxd, Netflix or Trakt counts as watched too.
      const watched = new Set(Object.keys(me.seen || {}));
      // Jellyfin: the person's own account, matched by name.
      for (const sv of db.services.filter(x => isJF(x) && allowed(x))) { try {
        const u = ((await (await jfGet(sv, '/Users')).json()) || []).find(x => names.includes(String(x.Name || '').trim().toLowerCase())); if (!u) continue;
        const l = (await (await jfGet(sv, `/Users/${u.Id}/Items?Filters=IsPlayed&SortBy=DatePlayed&SortOrder=Descending&Recursive=true&IncludeItemTypes=Movie,Episode&Fields=ProviderIds&Limit=60`)).json()).Items || [];
        const series = [...new Set(l.filter(x => x.Type === 'Episode' && x.SeriesId).map(x => x.SeriesId))].slice(0, 20);
        const sm = series.length ? ((await (await jfGet(sv, `/Items?Ids=${series.join(',')}&Fields=ProviderIds`)).json()).Items || []) : [];
        for (const x of l) {
          const it = x.Type === 'Episode' ? sm.find(y => y.Id === x.SeriesId) : x; if (!it) continue;
          const tm = +((it.ProviderIds || {}).Tmdb || 0), type = x.Type === 'Episode' ? 'tv' : 'movie';
          if (tm) { watched.add(type + ':' + tm); add(type, tm, it.Name, 'watched'); }
        }
      } catch {} }
      // Plex, through Tautulli: what the person watched, mapped to TMDB through Plex's own ids.
      const tt = db.services.find(x => x.type === 'tautulli');
      if (seeds.length < 3 && tt) { try {
        const t = async (cmd, extra = '') => { const r2 = await fetch(`${tt.url.replace(/\/+$/, '')}/api/v2?apikey=${encodeURIComponent(tt.apiKey || '')}&cmd=${cmd}${extra}`, { signal: AbortSignal.timeout(10000) }); const d = await r2.json(); return d.response.data; };
        const who = ((await t('get_users')) || []).find(x => names.includes(String(x.username || '').trim().toLowerCase()) || names.includes(String(x.friendly_name || '').trim().toLowerCase()));
        if (who) {
          const h = ((await t('get_history', `&user_id=${encodeURIComponent(who.user_id)}&length=40`)) || {}).data || [];
          const keys = [...new Map(h.map(x => [x.media_type === 'episode' ? x.grandparent_rating_key : x.rating_key, x])).values()].slice(0, 6);
          for (const x of keys) { try {
            const md = await t('get_metadata', '&rating_key=' + encodeURIComponent(x.media_type === 'episode' ? x.grandparent_rating_key : x.rating_key));
            const g = (md.guids || []).map(String).find(v => v.startsWith('tmdb://')), type = x.media_type === 'episode' ? 'tv' : 'movie';
            if (g) { const tm = +g.slice(7); watched.add(type + ':' + tm); add(type, tm, md.title || x.grandparent_title || x.title, 'watched'); }
          } catch {} }
        }
      } catch {} }
      // Plex itself, when there is no Tautulli: the person's account on the server, its watch history, and Plex's TMDB ids.
      if (seeds.length < 3) for (const sv of db.services.filter(x => x.type === 'plex' && allowed(x))) { try {
        const acc = ((((await plexGet(sv, '/accounts')).MediaContainer) || {}).Account || []).find(x => names.includes(String(x.name || '').trim().toLowerCase()));
        if (!acc) continue;
        const h = (((await plexGet(sv, `/status/sessions/history/all?sort=viewedAt:desc&accountID=${encodeURIComponent(acc.id)}&X-Plex-Container-Start=0&X-Plex-Container-Size=60`)).MediaContainer) || {}).Metadata || [];
        const keys = [...new Map(h.map(x => { const k = x.type === 'episode' ? x.grandparentRatingKey || String(x.grandparentKey || '').split('/').pop() : x.ratingKey; return [k, { k, type: x.type === 'episode' ? 'tv' : 'movie' }]; })).values()].filter(x => x.k).slice(0, 6);
        for (const x of keys) { try {
          const md = ((((await plexGet(sv, `/library/metadata/${encodeURIComponent(x.k)}?includeGuids=1`)).MediaContainer) || {}).Metadata || [])[0];
          const g = ((md && md.Guid) || []).map(y => String(y.id)).find(v => v.startsWith('tmdb://'));
          if (g) { const tm = +g.slice(7); watched.add(x.type + ':' + tm); add(x.type, tm, md.title, 'watched'); }
        } catch {} }
      } catch {} }
      // What they asked for, and their watchlist.
      for (const r2 of db.requests.filter(x => x.uid === me.id && x.status !== 'declined').slice(-10).reverse()) add(r2.mediaType, +r2.mediaId, r2.title, 'asked');
      for (const w of (db.watchlist || []).filter(x => x.uid === me.id).sort((a, b) => b.added - a.added).slice(0, 5)) add(w.type, w.id, w.title, 'watchlist');
      const sv = db.services.filter(allowed).find(x => x.type === 'seerr'), idx = await libIndex().catch(() => null), shown = new Set(), rows = [];
      for (const sd of seeds.slice(0, 4)) {
        let rec = null;
        if (sv) rec = await call(sv, `/api/v1/${sd.type}/${sd.id}/recommendations`).catch(() => null);
        if (!((rec && rec.results) || []).length && listKeys().tmdb) rec = await lists.recommendations(sd.type, sd.id).catch(() => null);
        const items = ((rec && rec.results) || []).map(x => mediaCard(x, idx, x.mediaType || x.media_type || sd.type)).filter(Boolean)
          .filter(x => kidCard(idx, x) && !watched.has(x.type + ':' + x.id) && !shown.has(x.type + ':' + x.id) && !seeds.some(y => y.type === x.type && y.id === x.id) && !(me.notInto || []).includes(x.type + ':' + x.id)).slice(0, 16);
        items.forEach(x => shown.add(x.type + ':' + x.id));
        if (items.length >= 2) rows.push({ because: { type: sd.type, id: sd.id, title: sd.title }, source: sd.source, items: items.map(({ votes, date, ...x }) => x) });
        if (rows.length >= 3) break;
      }
      const v = { rows }; mon.forYou[me.id] = { at: Date.now(), v }; return send(res, 200, v);
    }
    // A collection (franchise): every film in it, which are here, and asking for the missing ones in one go.
    const collOf = async id => {
      const sv = db.services.filter(allowed).find(x => x.type === 'seerr');
      let d = null;
      if (sv) d = await call(sv, `/api/v1/collection/${id}`).catch(() => null);
      if ((!d || !d.name) && listKeys().tmdb) d = await lists.collection(id).catch(() => null);
      if (!d || !d.name) return null;
      const idx = await libIndex().catch(() => null);
      const parts = (d.parts || []).map(x => mediaCard(x, idx, 'movie')).filter(Boolean).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
      return { id, name: cut(d.name, 160), overview: cut(d.overview, 3000), poster: tmdbImg(d.posterPath || d.poster_path, 'w342'), backdrop: tmdbImg(d.backdropPath || d.backdrop_path, 'w780'),
        seerr: sv ? sv.id : '', parts: parts.map(({ votes, ...x }) => ({ ...x, requested: db.requests.some(r => r.mediaType === 'movie' && +r.mediaId === x.id && r.status !== 'declined') })) };
    };
    if (p === '/api/collection' && m === 'GET') {
      const id = Math.round(+new URL(req.url, 'http://x').searchParams.get('id'));
      if (!(id > 0)) return send(res, 400, { error: 'Bad request' });
      const c = await collOf(id); if (c && me.kids) { const idx = await libIndex().catch(() => null); c.parts = c.parts.filter(x => kidCard(idx, x)); if (!c.parts.length) return send(res, 404, { error: 'Not found' }); }
      return c ? send(res, 200, c) : send(res, 404, { error: 'This collection is not known (it needs Seerr, or a TMDB key).' });
    }
    if ((r = p.match(/^\/api\/collection\/(\d+)\/request$/)) && m === 'POST') {
      if (deny('request', 'make requests')) return;
      const c = await collOf(+r[1]); if (!c) return send(res, 404, { error: 'Not found' });
      if (!c.seerr) return send(res, 400, { error: 'Requests need Seerr' });
      const missing = c.parts.filter(x => !x.inLib && !(x.available >= 2) && !x.requested && x.year && x.year <= String(new Date().getFullYear() + 1)).slice(0, 30), out = { asked: 0, approved: 0, waiting: 0, errors: [] };
      for (const x of missing) {
        const [code, body] = await makeRequest({ sid: c.seerr, mediaType: 'movie', mediaId: x.id, title: x.title, year: x.year, poster: x.poster, via: 'collection' });
        if (code === 200) { out.asked++; body.status === 'approved' ? out.approved++ : out.waiting++; } else { out.errors.push(`${x.title}: ${body.error}`); if (code === 429) break; }
      }
      return send(res, 200, out);
    }
    // The collections in a Radarr library: how many of each are here.
    if (p === '/api/library/collections' && m === 'GET') {
      const sv = arr(db.services.find(x => x.id === new URL(req.url, 'http://x').searchParams.get('sid')));
      if (!sv || sv.type !== 'radarr') return send(res, 404, { error: 'Pick a Radarr' });
      const [cl, mv] = await Promise.all([call(sv, '/api/v3/collection').catch(() => null), call(sv, '/api/v3/movie')]);
      const mvs = (Array.isArray(mv) ? mv : []).filter(x => kidsOk(me, x.certification)), have = new Set(mvs.map(x => +x.tmdbId)), byColl = new Map();
      for (const x of mvs) { const c = x.collection; if (c && +c.tmdbId > 0) { const e = byColl.get(+c.tmdbId) || { id: +c.tmdbId, name: c.title || c.name || '', have: 0, total: 0, poster: '' }; e.have++; if (!e.poster) e.poster = ((x.images || []).find(i => i.coverType === 'poster') || {}).remoteUrl || ''; byColl.set(+c.tmdbId, e); } }
      for (const c of Array.isArray(cl) ? cl : []) {
        const e = byColl.get(+c.tmdbId) || { id: +c.tmdbId, name: c.title, have: 0, total: 0, poster: '' };
        e.name = c.title || e.name; e.total = (c.movies || []).length || e.total; e.have = (c.movies || []).filter(m2 => have.has(+m2.tmdbId)).length || e.have;
        e.poster = ((c.images || []).find(i => i.coverType === 'poster') || {}).remoteUrl || e.poster; if (e.have) byColl.set(e.id, e);
      }
      return send(res, 200, [...byColl.values()].filter(x => x.id > 0 && x.name).map(x => ({ ...x, total: Math.max(x.total, x.have) })).sort((a, b) => a.name.localeCompare(b.name)));
    }
    // One movie or show, in full: for the title page in the phone app. From Seerr, or from TMDB when there is no Seerr.
    // A link shared to the app (IMDb, TMDB): which title page it is. TMDB numbers come straight from the link; an IMDb
    // number is looked up with TMDB when there is a key, then in Radarr and Sonarr.
    if (p === '/api/resolve' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, imdb = String(q.get('imdb') || '');
      if (!/^tt\d{5,10}$/.test(imdb)) return send(res, 400, { error: 'Not an IMDb link' });
      let hit = null;
      if (listKeys().tmdb) hit = await lists.findImdb(imdb).catch(() => null);
      for (const sv of db.services.filter(x => x.type === 'radarr' && allowed(x))) { if (hit) break;
        const x = await ext(sv, '/api/v3/movie/lookup/imdb?imdbId=' + imdb).catch(() => null); if (x && x.tmdbId) hit = { type: 'movie', id: x.tmdbId }; }
      for (const sv of db.services.filter(x => x.type === 'sonarr' && allowed(x))) { if (hit) break;
        const l = await ext(sv, '/api/v3/series/lookup?term=' + encodeURIComponent('imdb:' + imdb)).catch(() => null), x = Array.isArray(l) && l[0];
        if (x && x.tmdbId) hit = { type: 'tv', id: x.tmdbId }; }
      return hit ? send(res, 200, hit) : send(res, 404, { error: 'Could not find that title. Add a TMDB key under Settings → Discover lists, or Radarr or Sonarr.' });
    }
    if (p === '/api/title' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, type = q.get('type') === 'tv' ? 'tv' : 'movie', id = Math.round(+q.get('id'));
      if (!(id > 0)) return send(res, 400, { error: 'Bad request' });
      const sv = db.services.filter(allowed).find(x => x.type === 'seerr');
      let d = null;
      let rec = null;
      if (sv) [d, rec] = await Promise.all([call(sv, `/api/v1/${type}/${id}`).catch(() => null), call(sv, `/api/v1/${type}/${id}/recommendations`).catch(() => null)]);
      if (!d && listKeys().tmdb) { d = await lists.details(type, id).catch(() => null); rec = d && d.recommendations; }
      if (sv && d && !((rec && rec.results) || []).length) rec = await call(sv, `/api/v1/${type}/${id}/similar`).catch(() => null);
      if (!d || !(d.title || d.name)) return send(res, 404, { error: sv ? 'Seerr does not know this title.' : 'This page needs Seerr, or a TMDB key under Settings → Discover lists.' });
      const pk = (o, a, b) => o[a] != null ? o[a] : o[b], v = (a, b) => pk(d, a, b), img = (x, w) => !x ? '' : /^https?:\/\//.test(x) ? String(x).slice(0, 600) : /^\/[\w./-]+$/.test(x) ? 'https://image.tmdb.org/t/p/' + w + x : '';
      const credits = d.credits || {}, vids = (d.relatedVideos || ((d.videos || {}).results || []).map(x => ({ type: x.type, site: x.site, key: x.key, name: x.name })));
      const trailer = (Array.isArray(vids) ? vids : []).find(x => /^trailer$/i.test(x.type || '') && /youtube/i.test(x.site || '') && /^[\w-]{6,20}$/.test(x.key || ''));
      const idx = await libIndex().catch(() => null), inLib = idx && idx[type].get(id), libSvc = inLib && db.services.find(x => x.id === inLib.sid && allowed(x));
      if (me.kids && !kidCard(idx, { type, id })) return send(res, 404, { error: 'Not found' });
      const reqs = db.requests.filter(x => x.mediaType === type && +x.mediaId === id && (me.role === 'admin' || x.uid === me.id));
      const date = String(v('releaseDate', 'release_date') || v('firstAirDate', 'first_air_date') || '');
      const rt = +v('runtime', 'runtime') || +((v('episodeRunTime', 'episode_run_time') || [])[0]) || 0;
      return send(res, 200, { type, id, title: cut(d.title || d.name, 200), year: date.slice(0, 4), date: date.slice(0, 10), tagline: cut(d.tagline, 300), overview: cut(d.overview, 4000),
        poster: img(v('posterPath', 'poster_path'), 'w342'), backdrop: img(v('backdropPath', 'backdrop_path'), 'w780'), rating: Math.round((+v('voteAverage', 'vote_average') || 0) * 10) / 10, runtime: rt,
        genres: (d.genres || []).map(g => cut(g.name, 40)).filter(Boolean).slice(0, 6), status: cut(d.status, 40),
        studio: cut(((type === 'tv' ? d.networks : d.productionCompanies || d.production_companies) || [])[0] && ((type === 'tv' ? d.networks : d.productionCompanies || d.production_companies)[0].name), 80),
        maker: (m => m && +m.id > 0 ? { id: +m.id, name: cut(m.name, 80), kind: type === 'tv' ? 'network' : 'studio' } : null)(((type === 'tv' ? d.networks : d.productionCompanies || d.production_companies) || [])[0]),
        cast: (credits.cast || []).slice(0, 20).map(c => ({ id: Math.round(+c.id) || 0, name: cut(c.name, 80), role: cut(c.character, 80), photo: img(pk(c, 'profilePath', 'profile_path'), 'w185') })),
        similar: (((rec && rec.results) || [])).map(x => mediaCard(x, idx, x.mediaType || x.media_type || type)).filter(x => x && kidCard(idx, x)).slice(0, 20).map(({ votes, date, ...x }) => x),
        seasons: type === 'tv' ? (d.seasons || []).filter(x => +pk(x, 'seasonNumber', 'season_number') > 0).map(x => ({ n: +pk(x, 'seasonNumber', 'season_number'), episodes: +pk(x, 'episodeCount', 'episode_count') || 0, name: cut(x.name, 80), date: String(pk(x, 'airDate', 'air_date') || '').slice(0, 10) })) : [],
        trailer: trailer ? trailer.key : '', seerr: sv ? sv.id : '', available: +((d.mediaInfo || {}).status) || 0,
        watch: (db.watchlist || []).some(w => w.uid === me.id && w.type === type && w.id === id),
        collection: (c => c && +c.id > 0 ? { id: +c.id, name: cut(c.name, 120), poster: img(pk(c, 'posterPath', 'poster_path'), 'w342') } : null)(d.collection || d.belongs_to_collection),
        ids: (e => ({ type, tmdb: id, imdb: /^tt\d+$/.test(String(e.imdbId || e.imdb_id || d.imdbId || d.imdb_id || '')) ? String(e.imdbId || e.imdb_id || d.imdbId || d.imdb_id) : '', tvdb: Math.round(+(e.tvdbId || e.tvdb_id || 0)) || 0 }))(d.externalIds || d.external_ids || {}),
        library: libSvc ? { sid: libSvc.id, id: inLib.id, kind: type, slug: cut(inLib.slug || '', 200) } : null, request: reqs.length ? { status: reqs[reqs.length - 1].status, stage: reqs[reqs.length - 1].stage || reqs[reqs.length - 1].status } : null });
    }
    // More from one studio (movies) or one network (shows), through Seerr or a TMDB key.
    if (p === '/api/maker' && m === 'GET') {
      if (me.kids) return send(res, 403, { error: 'Not on a kids profile' });
      const q = new URL(req.url, 'http://x').searchParams, type = q.get('type') === 'tv' ? 'tv' : 'movie', id = Math.round(+q.get('id'));
      if (!(id > 0)) return send(res, 400, { error: 'Bad request' });
      const sv = db.services.filter(allowed).find(x => x.type === 'seerr');
      const d = await swr('maker:' + type + ':' + id, 6 * 3600e3, 24 * 3600e3, async () => {
        let r2 = sv ? await call(sv, type === 'tv' ? `/api/v1/discover/tv/network/${id}` : `/api/v1/discover/movies/studio/${id}`).catch(() => null) : null;
        if (!(r2 && (r2.results || []).length) && listKeys().tmdb) r2 = await lists.byMaker(type, id).catch(() => null);
        if (!r2) throw new Error('none');
        return r2;
      }).catch(() => null);
      if (!d) return send(res, 404, { error: sv ? 'Nothing found for it.' : 'This needs Seerr, or a TMDB key under Settings → Discover lists.' });
      const idx = await libIndex().catch(() => null), self = Math.round(+q.get('not')) || 0;
      return send(res, 200, ((d.results || [])).map(x => mediaCard(x, idx, x.mediaType || x.media_type || type)).filter(x => x && x.id !== self).slice(0, 20).map(({ votes, date, ...x }) => x));
    }
    // Deletes the downloaded file of a movie, an episode or a whole season; the title stays in the library.
    if (p === '/api/files' && m === 'DELETE') {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      const q = new URL(req.url, 'http://x').searchParams, s = arr(db.services.find(x => x.id === q.get('sid'))), kind = q.get('kind'), id = Math.round(+q.get('id'));
      if (!s || !(id > 0) || !['movie', 'episode', 'season'].includes(kind) || (kind === 'movie') !== (s.type === 'radarr')) return send(res, 400, { error: 'Bad request' });
      let ids = [], what = '';
      if (kind === 'movie') { const x = await call(s, '/api/v3/movie/' + id); if (x.movieFile && x.movieFile.id) ids = [x.movieFile.id]; what = x.title; }
      else if (kind === 'episode') { const x = await call(s, '/api/v3/episode/' + id); if (x.episodeFileId) ids = [x.episodeFileId]; what = (x.title ? `S${pad2(x.seasonNumber)}E${pad2(x.episodeNumber)} ${x.title}` : 'episode ' + id); }
      else { const n = Math.round(+q.get('season')); if (!(n >= 0)) return send(res, 400, { error: 'Bad request' });
        const fl = await call(s, '/api/v3/episodefile?seriesId=' + id); ids = (Array.isArray(fl) ? fl : []).filter(f => f.seasonNumber === n).map(f => f.id); what = 'season ' + n + ' of series ' + id; }
      if (!ids.length) return send(res, 404, { error: 'There is no file to delete.' });
      // Into the recycle bin first: the files are moved aside, then Radarr or Sonarr forgets them (it deletes nothing that is gone).
      let e = null;
      if (binDays()) {
        const fpaths = (await Promise.all(ids.map(fid => call(s, `/api/v3/${kind === 'movie' ? 'moviefile' : 'episodefile'}/${fid}`).then(x => x && x.path).catch(() => null)))).filter(Boolean);
        const parent = kind === 'movie' ? id : kind === 'season' ? id : await call(s, '/api/v3/episode/' + id).then(x => x.seriesId).catch(() => 0);
        if (fpaths.length === ids.length && parent) e = binPut(fpaths, { kind: 'files', name: cut(what, 200), by: me.name, sid: s.id, app: s.name, restore: { parent } });
      }
      try { for (const fid of ids) await call(s, `/api/v3/${kind === 'movie' ? 'moviefile' : 'episodefile'}/${fid}`, { method: 'DELETE' }); }
      catch (err) { if (e) { try { BIN.restore(e); } catch {} db.bin = binList().filter(x => x !== e); save(); } throw err; }
      swrDrop('lib:' + s.id);
      audit(me.name, 'Deleted files', s.name + ': ' + cut(what, 120) + ' (' + ids.length + ' file' + (ids.length === 1 ? '' : 's') + ')' + (e ? ', in the recycle bin' : ''));
      return send(res, 200, { deleted: ids.length, binned: e ? 1 : 0 });
    }
    if ((r = p.match(/^\/api\/requests\/(\w+)\/report$/)) && m === 'POST') {
      const x = db.requests.find(y => y.id === r[1]); if (!x || (me.role !== 'admin' && x.uid !== me.id)) return send(res, 404, { error: 'Not found' });
      const b = await readBody(req), text = String(b.text || '').trim().slice(0, 500); if (!text) return send(res, 400, { error: 'Please say what is wrong' });
      if (db.reports.some(y => y.rid === x.id && y.uid === me.id && y.status === 'open')) return send(res, 400, { error: 'You already reported this. An admin will take a look.' });
      let result = ''; if (x.status === 'approved' && Date.now() - (x.researched || 0) > 600000) { result = await researchRequest(x); if (result) x.researched = Date.now(); }
      const rp = { id: uid(), rid: x.id, uid: me.id, user: me.name, title: x.title, text, at: Date.now(), status: 'open', result };
      db.reports.push(rp); if (db.reports.length > 300) db.reports.splice(0, db.reports.length - 300); save(); audit(me.name, 'Reported a problem', x.title);
      feed('@admins', 'report', 'Problem report', `${me.name}: ${x.title}: ${text}`, 'requests');
      notify('reports', 'Problem report', `${me.name} reported a problem with ${x.title}: ${text}${result ? ' (' + result + ')' : ''}`).catch(() => {});
      return send(res, 200, { ok: true, result });
    }
    // A conversation on a request or a problem report: the person who made it and the admins write back and forth.
    // Each side hears about the other's message (in the bell, on the phone, and the admins' alert channels).
    if ((r = p.match(/^\/api\/(requests|reports)\/(\w+)\/messages$/)) && m === 'POST') {
      const isReq = r[1] === 'requests', x = (isReq ? db.requests : db.reports).find(y => y.id === r[2]);
      if (!x || (me.role !== 'admin' && x.uid !== me.id)) return send(res, 404, { error: 'Not found' });
      const b = await readBody(req), text = String(b.text || '').trim().slice(0, 1000); if (!text) return send(res, 400, { error: 'Write something first' });
      const l = x.msgs || (x.msgs = []); if (l.length >= 200) return send(res, 400, { error: 'This conversation is full' });
      const msg = { id: uid(), uid: me.id, user: me.name, admin: me.role === 'admin', text, at: Date.now() }; l.push(msg);
      if (!isReq && x.status === 'done' && me.role !== 'admin') x.status = 'open';    // writing again opens it again
      save();
      const about = isReq ? 'your request for ' + x.title : 'your report about ' + x.title, link = isReq ? 'requests' : 'requests';
      if (me.role === 'admin' && x.uid !== me.id) feed(x.uid, 'request', `${me.name} wrote about ${x.title}`, cut(text, 300), link);
      else {
        feed('@admins', 'report', `${me.name} wrote about ${x.title}`, cut(text, 300), link);
        notify(isReq ? 'requests' : 'reports', `${me.name} wrote about ${x.title}`, `${me.name} wrote about ${isReq ? 'their request for' : 'their problem report about'} ${x.title}: ${text}`).catch(() => {});
      }
      audit(me.name, 'Wrote about ' + (isReq ? 'a request' : 'a problem report'), x.title);
      return send(res, 200, { msgs: l, status: x.status });
    }
    // A problem with something in the library (not one of their requests): will not play, wrong language, bad copy…
    if (p === '/api/reports' && m === 'POST') {
      if (me.kids) return send(res, 403, { error: 'Not for kids profiles' });
      const b = await readBody(req), text = String(b.text || '').trim().slice(0, 500), title = String(b.title || '').trim().slice(0, 200);
      if (!text || !title) return send(res, 400, { error: 'Please say what is wrong' });
      const kind = ['movie', 'series', 'episode'].includes(b.kind) ? b.kind : '', key = cut(b.key || '', 80);
      if (db.reports.some(y => !y.rid && y.title === title && y.uid === me.id && y.status === 'open')) return send(res, 400, { error: 'You already reported this. An admin will take a look.' });
      const rp = { id: uid(), rid: null, uid: me.id, user: me.name, title, kind, key, sid: cut(b.sid || '', 40), text, at: Date.now(), status: 'open', result: '' };
      db.reports.push(rp); if (db.reports.length > 300) db.reports.splice(0, db.reports.length - 300); save(); audit(me.name, 'Reported a problem', title);
      feed('@admins', 'report', 'Problem report', `${me.name}: ${title}: ${text}`, 'requests');
      notify('reports', 'Problem report', `${me.name} reported a problem with ${title}: ${text}`).catch(() => {});
      return send(res, 200, rp);
    }
    if (p === '/api/reports' && m === 'GET') return send(res, 200, db.reports.filter(x => me.role === 'admin' || x.uid === me.id).slice(-100).reverse());
    if (p === '/api/requests' && m === 'GET') {
      if (Date.now() - mon.reqT > REQ_MS) { mon.reqT = Date.now(); await refreshRequests().catch(() => {}); }
      // Others' open requests come only when asked for (?others=1: the Requests page), so lists of "your requests" stay yours.
      const vo = votingOf().on && can('request') && new URL(req.url, 'http://x').searchParams.get('others') === '1', admin = me.role === 'admin';
      return send(res, 200, db.requests.filter(x => admin || x.uid === me.id || (vo && VOTES.isOpen(x))).slice(-150).reverse()
        .map(x => votingOf().on || admin ? VOTES.view(x, me, admin) : { ...x, stage: x.stage || x.status }));
    }
    // Family voting: "I want this too" on someone else's request (pressed again, the vote is taken back).
    if ((r = p.match(/^\/api\/requests\/(\w+)\/vote$/)) && m === 'POST') {
      if (deny('request', 'make requests')) return;
      if (!votingOf().on) return send(res, 400, { error: 'Voting is turned off' });
      const x = db.requests.find(y => y.id === r[1]);
      if (!x || !VOTES.isOpen(x)) return send(res, 404, { error: 'That request is no longer open' });
      if (x.uid === me.id) return send(res, 400, { error: 'You asked for it, so your vote is already counted' });
      const on = VOTES.toggle(x, me.id); save(); audit(me.name, on ? 'Voted for a request' : 'Took back a vote', x.title);
      if (on && x.status === 'pending') feed('@admins', 'request', 'Another vote', `${me.name} wants ${x.title} too (${VOTES.wantsOf(x)} people)`, 'requests', x.id);
      if (on) await voteApprove(x, seerrAdd);
      return send(res, 200, VOTES.view(x, me, me.role === 'admin'));
    }
    // "What uses the space": each library's size, the biggest titles, what came in lately, and who asked for what.
    if (p === '/api/storage' && m === 'GET') {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      const arrs = db.services.filter(x => ['sonarr', 'radarr'].includes(x.type) && x.url && x.apiKey);
      const libs = await swr('storage', 10 * 60000, 24 * 3600e3, () => Promise.all(arrs.map(async a => ({ sid: a.id, name: a.name, type: a.type,
        items: await arrGet(a, a.type === 'sonarr' ? '/api/v3/series' : '/api/v3/movie').catch(() => []) }))));
      const sum = STOR.summarize(libs, db.requests, db.users);
      const disks = Object.values(db.diskHist || {}).filter(e => e.pts.length).map(e => ({ name: e.name || e.path, path: e.path, total: e.total, free: e.pts[e.pts.length - 1][1],
        fc: { ...DFC.forecast(e.pts), daily: DFC.daily(e.pts).map(x => x[1]) } })).sort((a, b) => (a.fc.days ?? 1e9) - (b.fc.days ?? 1e9));
      return send(res, 200, { ...sum, disks });
    }
    if (p === '/api/requests/voting' && m === 'GET') return send(res, 200, votingOf());
    if (p === '/api/requests/voting' && m === 'PUT') {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      const b = await readBody(req), v = votingOf();
      db.settings.voting = { on: 'on' in b ? !!b.on : v.on, auto: 'auto' in b ? Math.min(20, Math.max(0, Math.round(+b.auto) || 0)) : v.auto };
      save(); audit(me.name, 'Changed family voting', db.settings.voting.on ? (db.settings.voting.auto ? `approve by itself at ${db.settings.voting.auto} people` : 'on') : 'off');
      if (db.settings.voting.on && db.settings.voting.auto) for (const x of db.requests.filter(y => y.status === 'pending')) await voteApprove(x, seerrAdd);
      return send(res, 200, votingOf());
    }
    if (p === '/api/library' && m === 'GET') {
      const s = arr(db.services.find(x => x.id === new URL(req.url, 'http://x').searchParams.get('sid')));
      if (!s) return send(res, 404, { error: 'Pick a Sonarr or Radarr service' });
      // Kept for a minute, and shown at once when older while it is fetched again: a big library opens without waiting.
      const [d, profs] = await swr('lib:' + s.id, 60000, 24 * 3600e3, () => Promise.all([call(s, s.type === 'sonarr' ? '/api/v3/series' : '/api/v3/movie', { signal: AbortSignal.timeout(60000) }), call(s, '/api/v3/qualityprofile').catch(() => [])]));
      const prof = {}; (Array.isArray(profs) ? profs : []).forEach(q => { prof[q.id] = q.name; });
      return send(res, 200, d.filter(x => kidsOk(me, x.certification)).map(x => libItem(s, x, prof)));
    }
    // One show or movie, asked of Sonarr or Radarr right now (one just added is in it straight away).
    if (p === '/api/library/item' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, s = arr(db.services.find(x => x.id === q.get('sid'))), id = +q.get('id');
      if (!s || !Number.isInteger(id) || id < 1) return send(res, 404, { error: 'Not found' });
      let x; try { x = await call(s, (s.type === 'sonarr' ? '/api/v3/series/' : '/api/v3/movie/') + id); } catch { return send(res, 404, { error: 'It is no longer in ' + s.name }); }
      if (!x || !x.id || !kidsOk(me, x.certification)) return send(res, 404, { error: 'Not found' });
      const profs = await call(s, '/api/v3/qualityprofile').catch(() => []), prof = {}; (Array.isArray(profs) ? profs : []).forEach(q2 => { prof[q2.id] = q2.name; });
      return send(res, 200, libItem(s, x, prof));
    }
    // Whether a title (by TMDB number) is in a library this person can open: then it opens there, with everything.
    if (p === '/api/inlib' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, k = q.get('type') === 'tv' ? 'tv' : 'movie', id = +q.get('id');
      if (!(id > 0)) return send(res, 200, {});
      let idx = await libIndex().catch(() => null), e = idx && idx[k].get(id);
      // Not in it yet but asked for here and approved (Seerr adds it to Sonarr or Radarr a moment later): look again.
      if (!e && db.requests.some(r => r.mediaType === k && +r.mediaId === id && r.status === 'approved') && Date.now() - (inlibAgain[k + id] || 0) > 20000) {
        inlibAgain[k + id] = Date.now(); libIdx.t = 0; idx = await libIndexBuild().catch(() => null); e = idx && idx[k].get(id);
      }
      const sv = e && db.services.find(x => x.id === e.sid && allowed(x));
      return send(res, 200, sv && kidsOk(me, e.cert) ? { sid: sv.id, id: e.id, kind: k } : {});
    }
    const idsOf = (x, type) => ({ type, imdb: /^tt\d{1,10}$/.test(x.imdbId || '') ? x.imdbId : '', tmdb: Number.isInteger(+x.tmdbId) && +x.tmdbId > 0 ? +x.tmdbId : 0, tvdb: type === 'tv' && Number.isInteger(+x.tvdbId) && +x.tvdbId > 0 ? +x.tvdbId : 0 });
    if (p === '/api/filestatus' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, s = arr(db.services.find(x => x.id === q.get('sid'))), id = +q.get('id');
      if (!s || !Number.isInteger(id) || id < 1) return send(res, 404, { error: 'Not found' });
      const fileOf = f => f ? { name: cut(String(f.relativePath || f.path || '').split(/[\\/]/).pop(), 200), size: +f.size || 0, quality: cut(((f.quality || {}).quality || {}).name, 40), langs: (f.languages || []).map(l => cut(l && l.name, 30)).filter(Boolean).slice(0, 6),
        codec: cut(((f.mediaInfo || {}).videoCodec) || '', 20), added: f.dateAdded || '', path: cut(String(f.path || ''), 600), id: +f.id || 0 } : null;
      if (s.type === 'radarr') {
        const x = await call(s, '/api/v3/movie/' + id);
        return send(res, 200, { ids: idsOf(x, 'movie'), slug: cut(String(x.titleSlug || x.tmdbId || ''), 200), kind: 'movie', folder: cut(String(x.path || ''), 400), have: !!x.hasFile, monitored: !!x.monitored, released: x.isAvailable !== false, file: x.hasFile ? fileOf(x.movieFile) : null });
      }
      const x = await call(s, '/api/v3/episode/' + id); let f = x.hasFile ? x.episodeFile : null;
      if (x.hasFile && !f && x.episodeFileId) f = await call(s, '/api/v3/episodefile/' + x.episodeFileId).catch(() => null);
      const dt = x.airDateUtc || x.airDate || '', sr = x.seriesId ? await call(s, '/api/v3/series/' + x.seriesId).catch(() => null) : null;
      return send(res, 200, { ids: idsOf(sr || {}, 'tv'), slug: cut(String((sr || {}).titleSlug || ''), 200), kind: 'episode', have: !!x.hasFile, monitored: !!x.monitored, released: !dt || Date.parse(dt) <= Date.now(), file: x.hasFile ? fileOf(f) || {} : null });
    }
    if (p === '/api/artwork' && m === 'GET') {
      const svcs = db.services.filter(arr);
      const all = (await Promise.all(svcs.map(s => artItems(s).catch(() => [])))).flat().filter(x => kidsOk(me, x.cert)).map(({ fl, ...x }) => x);
      wpKick();
      const newest = [...all].sort((a, b) => String(b.added).localeCompare(String(a.added))), top = [...all].sort((a, b) => b.rating - a.rating);
      const hero = [], seen = new Set(), add = x => { const k = x.sid + ':' + x.id; if (!seen.has(k) && x.fanart && x.overview && hero.length < 8) { seen.add(k); hero.push(x); } };
      newest.slice(0, 40).forEach(x => hero.length < 4 && add(x)); top.slice(0, 40).forEach(add); newest.forEach(add);
      return send(res, 200, { hero, recent: newest.filter(x => x.poster).slice(0, 24), top: top.filter(x => x.poster).slice(0, 24),
        wall: shuffled(all.filter(x => x.poster)).slice(0, 40), shows: all.filter(x => x.tv).length, movies: all.filter(x => !x.tv).length });
    }
    if (p === '/api/artimg' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, s = arr(db.services.find(x => x.id === q.get('sid'))), pth = q.get('p') || '';
      if (!s || !/^\/MediaCover\/[\w./%-]+$/.test(pth) || pth.includes('..')) return send(res, 404, { error: 'Not found' });
      const x = await fetch(s.url.replace(/\/+$/, '') + pth, { signal: AbortSignal.timeout(15000), headers: { 'X-Api-Key': s.apiKey } });
      const b = Buffer.from(await x.arrayBuffer()), k = imgKind(b);
      if (!x.ok || !k || b.length > 9e6) return send(res, 404, { error: 'Not found' });
      res.writeHead(200, { 'Content-Type': WPM[k], 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' }); return res.end(b);
    }
    if ((r = p.match(/^\/api\/series\/(\w+)\/(\d+)$/)) && m === 'GET') {
      const s = arr(db.services.find(x => x.id === r[1])); if (!s || s.type !== 'sonarr') return send(res, 404, { error: 'Not found' });
      const [sr, eps, files] = await Promise.all([call(s, `/api/v3/series/${r[2]}`), call(s, `/api/v3/episode?seriesId=${r[2]}`), call(s, `/api/v3/episodefile?seriesId=${r[2]}`).catch(() => [])]);
      const fmap = {}; (Array.isArray(files) ? files : []).forEach(f => { fmap[f.id] = { q: ((f.quality || {}).quality || {}).name || '', size: f.size || 0, path: cut(String(f.path || f.relativePath || ''), 600) }; });
      const now = Date.now();
      return send(res, 200, { ids: idsOf(sr, 'tv'), id: sr.id, title: sr.title, folder: cut(String(sr.path || ''), 400), slug: cut(String(sr.titleSlug || ''), 200), monitored: !!sr.monitored, seasons: (sr.seasons || []).map(x => ({ n: x.seasonNumber, monitored: !!x.monitored })),
        episodes: (Array.isArray(eps) ? eps : []).map(e => { const dt = e.airDateUtc || e.airDate || '', f = fmap[e.episodeFileId] || {};
          return { id: e.id, season: e.seasonNumber, num: e.episodeNumber, title: e.title || '', overview: cut(e.overview, 2000), runtime: +e.runtime || 0, date: dt, monitored: !!e.monitored, has: !!e.hasFile, quality: f.q || '', size: f.size || 0, path: f.path || '', fileId: e.hasFile ? +e.episodeFileId || 0 : 0, aired: !!dt && Date.parse(dt) <= now }; })
          .sort((a, b) => a.season - b.season || a.num - b.num) });
    }
    if (p === '/api/monitor' && m === 'POST') {
      if (deny('add', 'change what is monitored')) return;
      const b = await readBody(req), s = arr(db.services.find(x => x.id === b.sid)), mon = !!b.monitored, id = +b.id;
      if (!s) return send(res, 404, { error: 'Not found' });
      const put = (path, obj) => call(s, path, { method: 'PUT', body: JSON.stringify(obj) });
      if (b.kind === 'movie' && s.type === 'radarr' && id > 0) { const mv = await call(s, `/api/v3/movie/${id}`); mv.monitored = mon; await put(`/api/v3/movie/${id}`, mv); }
      else if (b.kind === 'series' && s.type === 'sonarr' && id > 0) { const sr = await call(s, `/api/v3/series/${id}`); sr.monitored = mon; await put(`/api/v3/series/${id}`, sr); }
      else if (b.kind === 'season' && s.type === 'sonarr' && id > 0 && Number.isInteger(+b.season)) {
        const sr = await call(s, `/api/v3/series/${id}`), se = (sr.seasons || []).find(x => x.seasonNumber === +b.season);
        if (!se) return send(res, 404, { error: 'That season was not found' });
        se.monitored = mon; await put(`/api/v3/series/${id}`, sr);
        const ids = (await call(s, `/api/v3/episode?seriesId=${id}`)).filter(e => e.seasonNumber === +b.season).map(e => e.id);
        if (ids.length) await put('/api/v3/episode/monitor', { episodeIds: ids, monitored: mon });
      } else if (b.kind === 'episodes' && s.type === 'sonarr') {
        const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 500);
        if (!ids.length) return send(res, 400, { error: 'Bad request' });
        await put('/api/v3/episode/monitor', { episodeIds: ids, monitored: mon });
      } else return send(res, 400, { error: 'Bad request' });
      audit(me.name, mon ? 'Started monitoring' : 'Stopped monitoring', `${s.name} ${b.kind}${id > 0 ? ' ' + id : ''}${b.season != null ? ' season ' + b.season : ''}${b.kind === 'episodes' ? ' (' + b.ids.length + ')' : ''}`);
      return send(res, 200, {});
    }
    const plexMidCache = globalThis.__plexMid || (globalThis.__plexMid = {});
    const plex = async (s, pth) => {
      const x = await fetch(s.url.replace(/\/+$/, '') + pth, { signal: AbortSignal.timeout(8000), headers: { 'X-Plex-Token': s.apiKey, Accept: 'application/json' } });
      if (!x.ok) throw new Error('Plex returned ' + x.status); return x;
    };
    if ((r = p.match(/^\/api\/plex\/(\w+)\/now$/))) {
      const s = svcOf(r[1], 'plex'); if (!s) return send(res, 404, { error: 'Not found' });
      const lim = libLimited(me), recentRaw = async () => lim
        ? (await Promise.all(((me.plexLibs || {}).mine || []).map(k => plex(s, `/library/sections/${k}/recentlyAdded?X-Plex-Container-Start=0&X-Plex-Container-Size=60`).then(x => x.json()).then(j => (j.MediaContainer || {}).Metadata || []).catch(() => [])))).flat()
        : ((await plex(s, '/library/recentlyAdded?X-Plex-Container-Start=0&X-Plex-Container-Size=60').then(x => x.json())).MediaContainer || {}).Metadata || [];
      const [sessions, raw0] = await Promise.all([plexSessions(s), recentRaw()]);
      let raw = raw0;
      if (ownNames(me)) { const keep = await Promise.all(raw0.map(async x => { try { return !isHidden(me, await plexTags(s, String(x.type === 'episode' ? x.grandparentRatingKey : x.type === 'season' ? x.parentRatingKey : x.ratingKey || ''))); } catch { return false; } })); raw = raw0.filter((_, i) => keep[i]); }
      raw = pickRecent(raw, x => (x.addedAt || 0) * 1000);
      const th2 = x => x.grandparentThumb || x.parentThumb || x.thumb || '';
      const nm = x => x.type === 'episode' ? { title: x.grandparentTitle, sub: `S${pad2(x.parentIndex)}E${pad2(x.index)} ${x.title}` } : { title: x.title, sub: String(x.year || '') };
      const mineS = mineOnly(me, sessions), recent = raw.map(x => ({ ...nm(x), thumb: th2(x), key: String(x.ratingKey || '') }));
      // Continue watching: the owner's On Deck in Plex for an admin; for anyone else, what Tautulli saw them start and not finish.
      let cont = [];
      try {
        if (me.role === 'admin') cont = ((((await plex(s, '/library/onDeck?X-Plex-Container-Start=0&X-Plex-Container-Size=16').then(x => x.json())).MediaContainer) || {}).Metadata || [])
          .map(x => ({ ...nm(x), thumb: th2(x), key: String(x.ratingKey || ''), progress: x.duration ? Math.min(1, (+x.viewOffset || 0) / x.duration) : 0, next: !x.viewOffset }));
        else cont = await tautContinue(me);
      } catch {}
      grant(me, s.id, [...mineS.map(x => x.thumb), ...recent.map(x => x.thumb), ...cont.map(x => x.thumb)]);
      // The server's ID, so a title can be opened in Plex's own page.
      if (!plexMidCache[s.id]) try { plexMidCache[s.id] = (((await plex(s, '/identity').then(x => x.json())).MediaContainer) || {}).machineIdentifier || ''; } catch {}
      return send(res, 200, { sessions: mineS, recent, cont, machine: plexMidCache[s.id] || '' });
    }
    if ((r = p.match(/^\/api\/plex\/(\w+)\/img$/))) {
      const s = svcOf(r[1], 'plex'), pth = new URL(req.url, 'http://x').searchParams.get('p') || '';
      if (!s || !/^\/library\/[\w\/.-]+$/.test(pth) || pth.includes('..')) return send(res, 400, { error: 'Bad request' });
      if (!mayImg(me, s.id, pth)) return send(res, 403, { error: 'Not available to your profile' });
      const x = await plex(s, pth);
      res.writeHead(200, { 'Content-Type': x.headers.get('content-type') || 'image/jpeg', 'Cache-Control': 'private, max-age=3600' });
      return res.end(Buffer.from(await x.arrayBuffer()));
    }
    if ((r = p.match(/^\/api\/(?:jellyfin|emby)\/(\w+)\/now$/))) {
      const s = svcOf(r[1], 'jellyfin'); if (!s) return send(res, 404, { error: 'Not found' });
      const [sessions, b] = await Promise.all([jfSessions(s), jfGet(s, '/Items?SortBy=DateCreated&SortOrder=Descending&Recursive=true&IncludeItemTypes=Movie,Series&Fields=DateCreated&Limit=60').then(x => x.json())]);
      const mineJ = mineOnly(me, sessions);
      // Continue watching: the person's own Jellyfin account (matched by name), where they stopped.
      let cont = [];
      try { const names = [me.name, me.plex && me.plex.name, me.plexName].filter(Boolean).map(x => String(x).trim().toLowerCase());
        const ju = ((await (await jfGet(s, '/Users')).json()) || []).find(x => names.includes(String(x.Name || '').trim().toLowerCase()));
        if (ju) cont = (((await (await jfGet(s, `/Users/${ju.Id}/Items/Resume?Limit=16&Recursive=true&Fields=PrimaryImageAspectRatio&MediaTypes=Video`)).json()) || {}).Items || []).map(x => ({
          title: cut(x.Type === 'Episode' ? x.SeriesName : x.Name, 120), sub: x.Type === 'Episode' ? `S${pad2(x.ParentIndexNumber)}E${pad2(x.IndexNumber)} ${cut(x.Name, 80)}` : String(x.ProductionYear || ''),
          thumb: x.Type === 'Episode' && x.SeriesId ? x.SeriesId : x.Id, key: x.Id, progress: Math.min(1, ((x.UserData || {}).PlayedPercentage || 0) / 100) })); } catch {}
      grant(me, s.id, [...mineJ.map(x => x.thumb), ...cont.map(x => x.thumb)]); return send(res, 200, { cont, sessions: mineJ, recent: ownNames(me) ? [] : pickRecent(b.Items || [], x => Date.parse(x.DateCreated)).map(x => ({ title: cut(x.Name, 120), sub: String(x.ProductionYear || ''), thumb: x.Id, key: x.Id })), server: b.ServerId || ((b.Items || [])[0] || {}).ServerId || '' });
    }
    if ((r = p.match(/^\/api\/(?:jellyfin|emby)\/(\w+)\/img$/))) {
      const s = svcOf(r[1], 'jellyfin'), id = new URL(req.url, 'http://x').searchParams.get('p') || '';
      if (!s || !/^[0-9a-fA-F-]{32,36}$/.test(id)) return send(res, 400, { error: 'Bad request' });
      if (!mayImg(me, s.id, id)) return send(res, 403, { error: 'Not available to your profile' });
      const x = await jfGet(s, `/Items/${id}/Images/Primary?maxHeight=450&quality=85`);
      res.writeHead(200, { 'Content-Type': x.headers.get('content-type') || 'image/jpeg', 'Cache-Control': 'private, max-age=3600' });
      return res.end(Buffer.from(await x.arrayBuffer()));
    }
    if ((r = p.match(/^\/api\/(?:jellyfin|emby)\/(\w+)\/terminate$/)) && m === 'POST') {
      if (adminOnly()) return;   // as with Plex: only an admin stops someone's stream
      const s = svcOf(r[1], 'jellyfin'), b = await readBody(req); if (!s || !/^[0-9a-fA-F-]{8,64}$/.test(b.session || '')) return send(res, 400, { error: 'Bad request' });
      // The reason first, as a message on their screen (Plex shows its own), then stop.
      if (b.reason) await jfGet(s, `/Sessions/${b.session}/Message`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ Header: 'GoatMediaStackarr', Text: cut(b.reason, 200), TimeoutMs: 10000 }) }).catch(() => {});
      await jfGet(s, `/Sessions/${b.session}/Playing/Stop`, { method: 'POST' });
      audit(me.name, 'Ended a Jellyfin stream', s.name); return send(res, 200, {});
    }
    // A message on a Jellyfin viewer's screen, without stopping (Plex has no way to do this).
    if ((r = p.match(/^\/api\/(?:jellyfin|emby)\/(\w+)\/message$/)) && m === 'POST') {
      if (adminOnly()) return;
      if (adminOnly()) return;
      const s = svcOf(r[1], 'jellyfin'), b = await readBody(req); if (!s || !/^[0-9a-fA-F-]{8,64}$/.test(b.session || '') || !String(b.text || '').trim()) return send(res, 400, { error: 'Bad request' });
      await jfGet(s, `/Sessions/${b.session}/Message`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ Header: cut(b.header || 'GoatMediaStackarr', 60), Text: cut(b.text, 300), TimeoutMs: 15000 }) });
      audit(me.name, 'Sent a message to a Jellyfin viewer', s.name); return send(res, 200, {});
    }
    const taut = async (s, cmd, extra = '') => {
      const x = await fetch(`${s.url.replace(/\/+$/, '')}/api/v2?apikey=${encodeURIComponent(s.apiKey)}&cmd=${cmd}${extra}`, { signal: AbortSignal.timeout(10000) });
      const d = await x.json().catch(() => null);
      if (!x.ok || !d || !d.response || d.response.result !== 'success') throw new Error((d && d.response && d.response.message) || 'Tautulli returned ' + x.status);
      return d.response.data;
    };
    const sab = sabGet;
    if (p === '/api/attention' && m === 'GET') {
      const items = [], add = (level, text, tab) => items.push({ level, text, tab }), mine = db.services.filter(allowed), plural = (n, a, b) => n === 1 ? a : b;
      for (const s of mine) { const h = health[s.id]; if (h && !h.ok) add('bad', `${s.name} is not responding`, 'st:apps'); }
      await Promise.all(mine.map(async s => { try {
        if (s.type === 'qbittorrent') {
          const l = await qb(s, '/api/v2/torrents/info'), now = Date.now() / 1000;
          const err = l.filter(x => x.state === 'error' || x.state === 'missingFiles'); if (err.length) add('bad', `${err.length} ${plural(err.length, 'download has an error', 'downloads have errors')} in ${s.name}`, 'dl');
          const stuck = l.filter(x => x.progress < 1 && !/^(paused|stopped|queued|error|missing)/.test(x.state) && x.last_activity > 0 && now - x.last_activity > 86400);
          if (stuck.length) add('warn', `${stuck.length} ${plural(stuck.length, 'download has', 'downloads have')} made no progress for a day`, 'dl');
          const v = await vpnStatus(s).catch(() => null); if (v && v.vpn === false) add('bad', `${s.name} is not using the VPN`, 'dl');
        } else if (s.type === 'unraid') {
          const k = (await gql(s, '{ array { capacity { kilobytes { used total } } } }')).array.capacity.kilobytes, pct = +k.used / +k.total * 100, lim = (db.alerts && db.alerts.diskPct) || 90;
          if (pct >= lim) add(pct >= 95 ? 'bad' : 'warn', `The Unraid array is ${pct.toFixed(0)}% full`, 'ur');
        } else if (s.type === 'sonarr' || s.type === 'radarr') {
          const q = await call(s, '/api/v3/queue?page=1&pageSize=100'), bad = (q.records || []).filter(x => ['warning', 'error'].includes(x.trackedDownloadStatus) || x.status === 'failed');
          if (bad.length) add('warn', `${bad.length} ${plural(bad.length, 'item', 'items')} in ${s.name}'s queue ${plural(bad.length, 'needs', 'need')} attention`, 'up');
        }
      } catch {} }));
      if (me.role === 'admin') { const n = db.requests.filter(x => x.status === 'pending').length; if (n) add('warn', `${n} ${plural(n, 'request is', 'requests are')} waiting for approval`, 'rq'); }
      return send(res, 200, items);
    }
    if (p === '/api/history' && m === 'GET') {
      const ids = new Set(db.services.filter(allowed).map(s => s.id)), now = Date.now(), mine = db.history.filter(h => ids.has(h.svc));
      const tot = ms => { const l = mine.filter(h => now - h.at < ms); return { count: l.length, bytes: l.reduce((a, h) => a + (h.size || 0), 0) }; };
      return send(res, 200, { items: mine.slice(-200).reverse(), day: tot(864e5), week: tot(7 * 864e5), month: tot(30 * 864e5) });
    }
    if ((r = p.match(/^\/api\/qb\/(\w+)\/match$/))) {
      const s = tcOf(r[1]); if (!s) return send(res, 404, { error: 'Not found' });
      const out = {};
      await Promise.all(db.services.filter(x => arr(x)).map(async x => { try {
        const q = await call(x, '/api/v3/queue?page=1&pageSize=200&' + (x.type === 'sonarr' ? 'includeSeries=true' : 'includeMovie=true'));
        for (const rec of q.records || []) if (rec.downloadId) out[String(rec.downloadId).toLowerCase()] = (x.type === 'sonarr' ? (rec.series || {}).title : (rec.movie || {}).title) || rec.title;
      } catch {} }));
      return send(res, 200, out);
    }
    if ((r = p.match(/^\/api\/qb\/(\w+)\/files$/)) && m === 'POST') {
      if (deny('control', 'change downloads')) return;
      const b = await readBody(req), s = svcOf(r[1], 'qbittorrent');
      const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(n => Number.isInteger(n) && n >= 0).slice(0, 3000);
      if (!s || !hs(b.hash) || String(b.hash).includes('|') || !ids.length || ![0, 1].includes(+b.priority)) return send(res, 400, { error: 'Bad request' });
      await qb(s, '/api/v2/torrents/filePrio', { hash: b.hash, id: ids.join('|'), priority: String(+b.priority) });
      return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/qb\/(\w+)\/schedule$/)) && m === 'GET') {
      const s = svcOf(r[1], 'qbittorrent'); if (!s) return send(res, 404, { error: 'Not found' });
      const a = await qb(s, '/api/v2/app/preferences'), z = n => String(n || 0).padStart(2, '0');
      return send(res, 200, { on: !!a.scheduler_enabled, from: z(a.schedule_from_hour) + ':' + z(a.schedule_from_min), to: z(a.schedule_to_hour) + ':' + z(a.schedule_to_min), days: a.scheduler_days || 0, action: a.max_ratio_act || 0 });
    }
    if (p === '/api/wanted' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, s = arr(db.services.find(x => x.id === q.get('sid')));
      if (!s) return send(res, 404, { error: 'Pick a Sonarr or Radarr service' });
      const kind = q.get('kind') === 'cutoff' ? 'cutoff' : 'missing', page = Math.max(1, +q.get('page') || 1), tv = s.type === 'sonarr', z = n => String(n || 0).padStart(2, '0');
      const d = await call(s, `/api/v3/wanted/${kind}?page=${page}&pageSize=30${tv ? '&sortKey=airDateUtc&sortDirection=descending&includeSeries=true' : ''}`);
      const poster = o => ((o.images || []).find(i => i.coverType === 'poster') || {}).remoteUrl || o.remotePoster;
      return send(res, 200, { total: d.totalRecords || 0, items: (d.records || []).map(x => tv
        ? { id: x.id, title: (x.series || {}).title || x.title, sub: `S${z(x.seasonNumber)}E${z(x.episodeNumber)} ${x.title}`, date: x.airDateUtc, poster: poster(x.series || {}), overview: x.overview || '', about: (x.series || {}).overview || '' }
        : { id: x.id, title: x.title, sub: String(x.year || ''), date: x.digitalRelease || x.physicalRelease || x.inCinemas, poster: poster(x), overview: x.overview || '', about: '' }) });
    }
    // Where a watched title is in the library (Sonarr or Radarr), matched by its name and year, so it can be opened.
    const libLinks = async o => {
      const items = (await Promise.all(db.services.filter(x => ['sonarr', 'radarr'].includes(x.type) && allowed(x)).map(sv => artItems(sv).catch(() => [])))).flat();
      const nt = t => String(t || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
      const find = (title, year, tv) => { const n = nt(title); const c = items.filter(x => x.tv === tv && nt(x.title) === n); const it = c.find(x => !year || !x.year || Math.abs(+x.year - +year) <= 1) || c[0];
        return it ? { sid: it.sid, id: it.id, kind: tv ? 'tv' : 'movie' } : null; };
      o.movies.forEach(x => { x.lib = find(x.title, x.year, false); }); o.tv.forEach(x => { x.lib = find(x.title, '', true); });
      o.history.forEach(x => { x.lib = x.type === 'episode' ? find(x.show, '', true) : x.type === 'movie' ? find(x.title, x.year, false) : null; });
      return o;
    };
    // The server's most watched movies and shows and most active viewers, counted in the libraries u can open only.
    // The newest log lines an added app keeps, through its own API.
    const appLog = async (s, src, max) => {
      const t = v => { const n = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? v : String(v).replace(' ', 'T')); return isNaN(n) ? 0 : n; };
      if (['sonarr', 'radarr', 'lidarr', 'readarr', 'prowlarr'].includes(s.type)) {
        const v = ['sonarr', 'radarr'].includes(s.type) ? 'v3' : 'v1', d = await call(s, `/api/${v}/log?page=1&pageSize=${Math.min(max, 1000)}&sortKey=time&sortDirection=descending`);
        return AL2.fromRows(src, (d && d.records) || [], x => ({ t: t(x.time), level: x.level, msg: (x.logger ? x.logger + ': ' : '') + (x.message || '') + (x.exception ? '\n' + x.exception : '') }));
      }
      if (s.type === 'qbittorrent') {
        const d = await qb(s, '/api/v2/log/main?last_known_id=-1'), tp = { 1: 'info', 2: 'info', 4: 'warn', 8: 'error' };
        return AL2.fromRows(src, (Array.isArray(d) ? d : []).slice(-max), x => ({ t: t(x.timestamp), level: tp[x.type] || 'info', msg: x.message }));
      }
      if (isSab(s)) { const d = await sabGet(s, 'mode=warnings'); return AL2.fromRows(src, (d && d.warnings) || [], x => typeof x === 'string' ? { t: 0, msg: x } : { t: t(x.time), level: x.type, msg: x.text }); }
      if (s.type === 'bazarr') { const d = await bz(s, '/api/system/logs'); return AL2.fromRows(src, ((d && d.data) || []).slice(0, max), x => ({ t: t(x.timestamp), level: x.type, msg: (x.message || '') + (x.exception ? '\n' + x.exception : '') })); }
      if (s.type === 'tautulli') { const d = await taut(s, 'get_logs', `&end=${max}`); return AL2.fromRows(src, Array.isArray(d) ? d : (d && d.data) || [], x => ({ t: t(x.time), level: x.loglevel, msg: (x.thread ? x.thread + ': ' : '') + (x.msg || '') })); }
      if (s.type === 'seerr') { const d = await call(s, `/api/v1/settings/logs?take=${Math.min(max, 500)}&skip=0&filter=debug`); return AL2.fromRows(src, (d && d.results) || [], x => ({ t: t(x.timestamp), level: x.level, msg: (x.label ? x.label + ': ' : '') + (x.message || '') })); }
      return [];
    };
    const serverTops = async (s, u, days) => {
      const secs = statSections(u); if (secs && !secs.length) return { movies: [], tv: [], users: [] };
      const homes = await Promise.all((secs || [null]).map(k => taut(s, 'get_home_stats', `&time_range=${days}&stats_count=25${k ? '&section_id=' + encodeURIComponent(k) : ''}`).catch(() => [])));
      const im = x => { const v = x && (x.grandparent_thumb || x.thumb); return /^\/library\/[\w\/.-]+$/.test(v || '') && !v.includes('..') ? v : ''; };
      const merge = (id, kf) => { const g = new Map(); for (const h of homes) for (const x of ((h || []).find(y => y.stat_id === id) || {}).rows || []) { const k = kf(x), e = g.get(k); if (e) { e.total_plays += +x.total_plays || 0; e.total_duration += +x.total_duration || 0; } else g.set(k, { ...x, total_plays: +x.total_plays || 0, total_duration: +x.total_duration || 0 }); } return [...g.values()].sort((a, b) => b.total_plays - a.total_plays); };
      const key = x => String(x.grandparent_rating_key || x.rating_key || '');
      const mv = (await statsVisible(u, merge('top_movies', x => x.rating_key || x.title), key)).slice(0, 10), tv = (await statsVisible(u, merge('top_tv', x => x.grandparent_rating_key || x.rating_key || x.title), key)).slice(0, 10);
      return { movies: mv.map(x => ({ title: cut(x.title, 120), plays: x.total_plays, thumb: im(x), year: x.year || '' })), tv: tv.map(x => ({ title: cut(x.title, 120), plays: x.total_plays, thumb: im(x) })),
        users: merge('top_users', x => x.user_id || x.user || x.friendly_name).slice(0, 10).map(x => ({ title: cut(x.friendly_name || x.user, 60), plays: x.total_plays, seconds: x.total_duration || 0 })) };
    };
    // ---------- Logs: the stack's apps (their own log files) and the apps added under Settings → Apps (through their APIs),
    // one at a time or all together, newest at the bottom.
    // Downloads → a torrent → Find on other trackers: cross-seed searches it now.
    if (p === '/api/crossseed/search' && m === 'POST') {
      if (deny('control', 'control downloads')) return;
      const b = await readBody(req), r2 = await crossSeedAsk(String(b.hash || ''), true);
      if (r2.ok) audit(me.name, 'Asked cross-seed to search', cut(b.name || b.hash, 120));
      return send(res, r2.ok ? 200 : 400, r2.ok ? { done: 'cross-seed is searching your other trackers. Matches show in Downloads, and the steps in Logs → cross-seed.' } : { error: r2.error });
    }
    if (p === '/api/maintenance' && m === 'GET') {
      if (adminOnly()) return;
      const c = maintCfg(), w = maintNow(c), st = db.settings.maintState || {};
      return send(res, 200, { ...c, open: !!w, watching: await watchingNow(), last: st.at ? { at: st.at, ran: st.ran || [] } : null, waiting: !!(w && !st.done) });
    }
    if (p === '/api/maintenance' && m === 'PUT') {
      if (adminOnly()) return;
      const b = await readBody(req), o = maintCfg(), d = Math.round(+b.day);
      if ('from' in b && hm(b.from) == null || 'to' in b && hm(b.to) == null) return send(res, 400, { error: 'Times are like 03:00' });
      db.settings.maint = { on: 'on' in b ? !!b.on : o.on, day: 'day' in b ? (d >= 0 && d <= 7 ? d : 0) : o.day, from: 'from' in b ? String(b.from).padStart(5, '0') : o.from, to: 'to' in b ? String(b.to).padStart(5, '0') : o.to,
        scans: 'scans' in b ? !!b.scans : o.scans, dupes: 'dupes' in b ? !!b.dupes : o.dupes };
      save(); audit(me.name, 'Changed the maintenance window', db.settings.maint.on ? `${db.settings.maint.from}–${db.settings.maint.to}` : 'off');
      return send(res, 200, db.settings.maint);
    }
    if (p === '/api/packs' && m === 'GET') {
      if (adminOnly()) return;
      const c = packCfg(), now = [];
      for (const sv of db.services.filter(x => x.type === 'sonarr')) try { for (const x of packSeasons(await ext(sv, '/api/v3/series'), c.min)) now.push({ app: sv.name, ...x }); } catch {}
      return send(res, 200, { ...c, now: now.slice(0, 50), log: (db.packLog || []).slice(0, 20) });
    }
    if (p === '/api/packs' && m === 'PUT') {
      if (adminOnly()) return;
      const b = await readBody(req), o = packCfg();
      db.settings.packs = { on: 'on' in b ? !!b.on : o.on, min: 'min' in b ? Math.min(50, Math.max(1, Math.round(+b.min) || 3)) : o.min };
      save(); audit(me.name, 'Changed Season packs', db.settings.packs.on ? 'on' : 'off');
      if (db.settings.packs.on) packTick().catch(() => {});
      return send(res, 200, db.settings.packs);
    }
    if (p === '/api/camrules' && m === 'GET') { if (adminOnly()) return; const c = camCfg(); return send(res, 200, { ...c, kinds: c.kinds, all: CAM_KINDS, waiting: await camList(c), log: (db.healLog || []).filter(x => / copy was removed| copy: /.test(x.what)).slice(0, 20) }); }
    if (p === '/api/camrules' && m === 'PUT') {
      if (adminOnly()) return;
      const b = await readBody(req), o = camCfg();
      db.settings.cam = { on: 'on' in b ? !!b.on : o.on, days: 'days' in b ? Math.min(30, Math.max(0, Math.round(+b.days) || 0)) : o.days,
        kinds: Array.isArray(b.kinds) ? b.kinds.filter(k => CAM_KINDS[k]) : o.kinds, search: 'search' in b ? !!b.search : o.search };
      save(); audit(me.name, 'Changed Replace cam copies', db.settings.cam.on ? 'on' : 'off'); return send(res, 200, db.settings.cam);
    }
    if (p === '/api/statuspage' && m === 'GET') { if (adminOnly()) return; const c = statusCfg(); return send(res, 200, { ...c, apps: statusApps(c).map(x => x.id), choices: db.services.filter(x => STATUS_TYPES.includes(x.type)).map(x => ({ id: x.id, name: x.name, type: x.type })), url: baseUrl() + '/status' }); }
    if (p === '/api/statuspage' && m === 'PUT') {
      if (adminOnly()) return;
      const b = await readBody(req), o = db.settings.status || {};
      db.settings.status = { on: 'on' in b ? !!b.on : !!o.on, title: b.title != null ? cut(String(b.title).trim(), 80) : o.title || '', note: b.note != null ? cut(String(b.note).trim(), 600) : o.note || '',
        apps: Array.isArray(b.apps) ? b.apps.filter(id => db.services.some(x => x.id === id && STATUS_TYPES.includes(x.type))) : o.apps, downloads: 'downloads' in b ? !!b.downloads : o.downloads !== false };
      save(); audit(me.name, 'Changed the status page', db.settings.status.on ? 'on' : 'off'); return send(res, 200, {});
    }
    if (p === '/api/appupdates' && m === 'GET') { if (adminOnly()) return; return send(res, 200, appNewsView()); }
    if (p === '/api/appupdates/check' && m === 'POST') { if (adminOnly()) return; await appNewsCheck(true); return send(res, 200, appNewsView()); }
    if (p === '/api/logs/sources' && m === 'GET') {
      if (adminOnly()) return;
      const stack = AL2.stackApps().map(n => ({ id: 'stack:' + n, name: stackLogName(n), kind: 'stack' }));
      const apps = db.services.filter(x => LOG_TYPES.includes(x.type) && !(x.managed && stack.some(y => y.id === 'stack:' + x.managed))).map(x => ({ id: 'app:' + x.id, name: x.name, kind: 'app', type: x.type }));
      return send(res, 200, { sources: [...stack, ...apps], dir: AL2.DIR() });
    }
    if (p === '/api/logs' && m === 'GET') {
      if (adminOnly()) return;
      const u = new URL(req.url, 'http://x');
      const want = String(u.searchParams.get('src') || 'all').split(',').filter(Boolean), max = Math.min(Math.max(+u.searchParams.get('lines') || 300, 50), 2000);
      const levels = String(u.searchParams.get('level') || '').split(',').filter(x => AL2.LEVELS.includes(x));
      const stack = AL2.stackApps(), all = want.includes('all');
      const ids = all ? [...stack.map(n => 'stack:' + n), ...db.services.filter(x => LOG_TYPES.includes(x.type) && !(x.managed && stack.includes(x.managed))).map(x => 'app:' + x.id)] : want.slice(0, 40);
      const failed = [];
      const lists = await Promise.all(ids.map(async id => {
        const [kind, key] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
        if (kind === 'stack') return stack.includes(key) ? AL2.readStack(key, max) : [];
        const s = db.services.find(x => x.id === key && LOG_TYPES.includes(x.type)); if (!s) return [];
        try { return await appLog(s, id, max); } catch (e) { failed.push({ id, name: s.name, error: e.message }); return []; }
      }));
      return send(res, 200, { lines: AL2.combine(lists, { q: u.searchParams.get('q') || '', levels, max }), failed, at: Date.now() });
    }
    if ((r = p.match(/^\/api\/tautulli\/(\w+)\/stats$/))) {
      const s = svcOf(r[1], 'tautulli'); if (!s) return send(res, 404, { error: 'Not found' });
      const days = [7, 30, 90].includes(+new URL(req.url, 'http://x').searchParams.get('days')) ? +new URL(req.url, 'http://x').searchParams.get('days') : 30;
      // Only admins see everyone's viewing. Anyone else gets their own, and the server's most watched titles and most
      // active viewers counted only in the libraries they can open, without the titles hidden from them.
      if (me.role !== 'admin') {
        const ob = [me.plex && me.plex.name, me.plexName, me.name].filter(Boolean).map(x => String(x).trim().toLowerCase());
        let who = null; try { who = ((await taut(s, 'get_users')) || []).find(x => ob.includes(String(x.username || '').trim().toLowerCase()) || ob.includes(String(x.friendly_name || '').trim().toLowerCase())); } catch {}
        const server = await serverTops(s, me, days).catch(() => ({ movies: [], tv: [], users: [] }));
        const none = { days, own: true, movies: [], tv: [], users: [], totals: { plays: 0, seconds: 0 }, byDate: null, byHour: null, byPlatform: null, history: [], server, unknown: true };
        if (!who || !who.user_id) { grant(me, s.id, [...server.movies, ...server.tv].map(x => x.thumb)); return send(res, 200, await libLinks(none).catch(() => none)); }
        const U = '&user_id=' + encodeURIComponent(who.user_id), sf = pr => pr.catch(() => null), im = x => { const v = x && (x.grandparent_thumb || x.thumb); return /^\/library\/[\w\/.-]+$/.test(v || '') && !v.includes('..') ? v : ''; };
        const [hist, byDate, byDur, byHour, byPlat] = await Promise.all([sf(taut(s, 'get_history', '&length=300' + U)), sf(taut(s, 'get_plays_by_date', `&time_range=${days}&y_axis=plays` + U)), sf(taut(s, 'get_plays_by_date', `&time_range=${days}&y_axis=duration` + U)),
          sf(taut(s, 'get_plays_by_hourofday', `&time_range=${days}&y_axis=plays` + U)), sf(taut(s, 'get_plays_by_top_10_platforms', `&time_range=${days}&y_axis=plays` + U))]);
        const ch = (c, n = 6) => c && Array.isArray(c.categories) ? { categories: c.categories.map(x => cut(x, 40)), series: (c.series || []).slice(0, n).map(z => ({ name: cut(z.name, 30), data: (z.data || []).map(v => +v || 0) })) } : null;
        const sm = c => c ? c.series.reduce((a, z) => a + z.data.reduce((q, v) => q + v, 0), 0) : 0, dur = ch(byDur), plays = ch(byDate), all = (hist || {}).data || [];
        const seen = await statsVisible(me, all, tautKey, true), rows = seen.filter(x => (x.date || 0) * 1000 >= Date.now() - days * 864e5), inPeriod = all.filter(x => (x.date || 0) * 1000 >= Date.now() - days * 864e5);
        const top = (type, key) => { const g = new Map(); for (const x of rows.filter(y => y.media_type === type)) { const t = cut(x[key] || x.title, 120), e = g.get(t) || { title: t, plays: 0, thumb: im(x), year: x.year || '' }; e.plays++; g.set(t, e); } return [...g.values()].sort((a, b) => b.plays - a.plays).slice(0, 10); };
        const outS = { days, own: true, movies: top('movie', 'title'), tv: top('episode', 'grandparent_title'), users: [{ title: cut(who.friendly_name || who.username, 60), plays: inPeriod.length, seconds: inPeriod.reduce((a, x) => a + (+x.duration || 0), 0) }], server,
          totals: { plays: sm(plays), seconds: sm(dur) }, byDate: plays, byHour: ch(byHour), byPlatform: ch(byPlat),
          history: seen.slice(0, 14).map(x => ({ user: x.friendly_name || x.user, title: x.full_title || x.title, show: x.grandparent_title || '', year: x.year || '', type: x.media_type, at: (x.date || 0) * 1000, player: x.player, pct: x.percent_complete, thumb: im(x) })) };
        grant(me, s.id, [...outS.movies, ...outS.tv, ...outS.history, ...server.movies, ...server.tv].map(x => x.thumb)); return send(res, 200, await libLinks(outS).catch(() => outS));
      }
      const soft = pr => pr.catch(() => null), img = x => { const v = x && (x.grandparent_thumb || x.thumb); return /^\/library\/[\w\/.-]+$/.test(v || '') && !v.includes('..') ? v : ''; };
      const [home, hist, byDate, byDur, byHour, byPlat] = await Promise.all([taut(s, 'get_home_stats', `&time_range=${days}&stats_count=10`), taut(s, 'get_history', '&length=14'),
        soft(taut(s, 'get_plays_by_date', `&time_range=${days}&y_axis=plays`)), soft(taut(s, 'get_plays_by_date', `&time_range=${days}&y_axis=duration`)),
        soft(taut(s, 'get_plays_by_hourofday', `&time_range=${days}&y_axis=plays`)), soft(taut(s, 'get_plays_by_top_10_platforms', `&time_range=${days}&y_axis=plays`))]);
      const pick = id => ((home || []).find(x => x.stat_id === id) || {}).rows || [];
      const chart = (c, n = 6) => c && Array.isArray(c.categories) ? { categories: c.categories.map(x => cut(x, 40)), series: (c.series || []).slice(0, n).map(z => ({ name: cut(z.name, 30), data: (z.data || []).map(v => +v || 0) })) } : null;
      const sum = c => c ? c.series.reduce((a, z) => a + z.data.reduce((q, v) => q + v, 0), 0) : 0, dur = chart(byDur), plays = chart(byDate);
      return send(res, 200, await libLinks({ days, movies: pick('top_movies').map(x => ({ title: x.title, plays: x.total_plays, thumb: img(x), year: x.year || '' })),
        tv: pick('top_tv').map(x => ({ title: x.title, plays: x.total_plays, thumb: img(x) })), users: pick('top_users').map(x => ({ title: x.friendly_name || x.user, plays: x.total_plays, seconds: x.total_duration || 0 })),
        totals: { plays: sum(plays), seconds: sum(dur) }, byDate: plays, byHour: chart(byHour), byPlatform: chart(byPlat),
        history: ((hist || {}).data || []).map(x => ({ user: x.friendly_name || x.user, title: x.full_title || x.title, show: x.grandparent_title || '', year: x.year || '', type: x.media_type, at: (x.date || 0) * 1000, player: x.player, pct: x.percent_complete, thumb: img(x) })) }));
    }
    if ((r = p.match(/^\/api\/tautulli\/(\w+)\/img$/))) {
      const s = svcOf(r[1], 'tautulli'), pth = new URL(req.url, 'http://x').searchParams.get('p') || '';
      if (!s || !/^\/library\/[\w\/.-]+$/.test(pth) || pth.includes('..')) return send(res, 400, { error: 'Bad request' });
      if (!mayImg(me, s.id, pth)) return send(res, 403, { error: 'Not available to your profile' });
      const x = await fetch(`${s.url.replace(/\/+$/, '')}/api/v2?apikey=${encodeURIComponent(s.apiKey)}&cmd=pms_image_proxy&img=${encodeURIComponent(pth)}&width=300&height=450&fallback=poster`, { signal: AbortSignal.timeout(10000) });
      const ct = x.headers.get('content-type') || '';
      if (!x.ok || !/^image\//.test(ct)) return send(res, 404, { error: 'No image' });
      res.writeHead(200, { 'Content-Type': ct, 'Cache-Control': 'private, max-age=86400' });
      return res.end(Buffer.from(await x.arrayBuffer()));
    }
    // ---- SABnzbd news servers (admins): list, add or change, test, remove.
    if ((r = p.match(/^\/api\/sab\/(\w+)\/servers(?:\/(test)|\/([\w.-]{1,80}))?$/))) {
      if (adminOnly()) return;
      const s = svcOf(r[1], 'sabnzbd'); if (!s) return send(res, 404, { error: 'Not found' });
      const pub = x => ({ name: x.name, displayname: x.displayname || x.name, host: x.host, port: +x.port || 0, ssl: !!+x.ssl, username: x.username || '',
        hasPassword: !!x.password, connections: +x.connections || 0, enable: !!+x.enable, priority: +x.priority || 0 });
      const list = async () => (((await sab(s, 'mode=get_config&section=servers')).config || {}).servers || []).map(pub);
      if (!r[2] && !r[3] && m === 'GET') return send(res, 200, await list());
      if (r[3] && m === 'DELETE') {
        if (DEMO) return send(res, 403, { error: 'This is turned off in the demo' });
        await sab(s, 'mode=del_config&section=servers&keyword=' + encodeURIComponent(r[3]));
        audit(me.name, 'Removed a usenet server', r[3]); return send(res, 200, await list());
      }
      if (m !== 'POST') return send(res, 404, { error: 'Not found' });
      const b = await readBody(req), host = String(b.host || '').trim(), port = +b.port || (b.ssl ? 563 : 119), conns = +b.connections || 8;
      if (!/^[A-Za-z0-9.-]{1,253}$/.test(host)) return send(res, 400, { error: 'Enter the server address, like news.example.com' });
      if (!(port >= 1 && port <= 65535)) return send(res, 400, { error: 'The port must be between 1 and 65535' });
      if (!(conns >= 1 && conns <= 100)) return send(res, 400, { error: 'Connections must be between 1 and 100' });
      if (/[\r\n]/.test(String(b.username || '') + String(b.password || ''))) return send(res, 400, { error: 'Bad sign-in details' });
      const name = String(b.name || host).replace(/[^\w.-]+/g, '_').slice(0, 80);
      const q = new URLSearchParams({ host, port: String(port), ssl: b.ssl ? '1' : '0', username: String(b.username || ''), connections: String(conns) });
      // A blank password keeps the one already saved (SABnzbd reads ***** as "the stored password").
      q.set('password', b.password ? String(b.password) : '*****');
      if (r[2] === 'test') {
        q.set('mode', 'config'); q.set('name', 'test_server'); q.set('server', String(b.name || ''));
        const t = ((await sab(s, q.toString())).value) || {};
        return send(res, 200, { ok: !!t.result, message: String(t.message || (t.result ? 'Connected' : 'Could not connect')) });
      }
      if (DEMO) return send(res, 403, { error: 'This is turned off in the demo' });
      if (!b.password && !b.name) return send(res, 400, { error: 'Enter the password for this server' });
      q.set('mode', 'set_config'); q.set('section', 'servers'); q.set('keyword', name); q.set('name', name);
      q.set('displayname', String(b.displayname || host).slice(0, 80)); q.set('enable', b.enable === false ? '0' : '1');
      if (!b.password) q.delete('password');
      await sab(s, q.toString());
      audit(me.name, b.name ? 'Changed a usenet server' : 'Added a usenet server', host); return send(res, 200, await list());
    }
    if ((r = p.match(/^\/api\/sab\/(\w+)\/queue$/))) {
      const s = svcOf(r[1], 'sabnzbd'); if (!s) return send(res, 404, { error: 'Not found' });
      const d = (await sab(s, 'mode=queue&limit=8')).queue || {};
      return send(res, 200, { paused: !!d.paused, status: d.status, speed: (+d.kbpersec || 0) * 1024, slots: +d.noofslots_total || +d.noofslots || 0, left: d.sizeleft, timeleft: d.timeleft,
        jobs: (d.slots || []).map(j => ({ name: j.filename, pct: +j.percentage || 0, size: j.size, left: j.timeleft })) });
    }
    if ((r = p.match(/^\/api\/sab\/(\w+)\/act$/)) && m === 'POST') {
      if (deny('control', 'control downloads')) return;
      const s = svcOf(r[1], 'sabnzbd'), b = await readBody(req); if (!s || !['pause', 'resume'].includes(b.op)) return send(res, 400, { error: 'Bad request' });
      await sab(s, 'mode=' + b.op); return send(res, 200, {});
    }
    if (p === '/api/sessions' && m === 'GET') {
      const all = me.role === 'admin' && new URL(req.url, 'http://x').searchParams.get('all') === '1';
      return send(res, 200, [...sessions].filter(([, v]) => !v.bot && (all || v.uid === me.id)).map(([k, v]) => ({ id: k.slice(0, 16), user: (userOf(v.uid) || {}).name || '?', device: devLabel(v.ua), ip: v.ip, at: v.at, seen: v.seen, current: k === th(token) })).sort((a, b) => b.seen - a.seen));
    }
    if (p === '/api/sessions/revoke' && m === 'POST') {
      const b = await readBody(req);
      for (const [k, v] of [...sessions]) {
        if (k === th(token) || !(v.uid === me.id || me.role === 'admin')) continue;
        if (b.others ? v.uid === me.id : k.slice(0, 16) === b.id) sessions.delete(k);
      }
      saveSess(); audit(me.name, 'Signed out devices', b.others ? 'all other devices' : cut(b.id, 16)); return send(res, 200, {});
    }
    if (p === '/api/me/notify' && m === 'PUT') {
      const v = String((await readBody(req)).url || '').trim();
      if (v && !/^https?:\/\//i.test(v)) return send(res, 400, { error: 'Enter a web address starting with https://' });
      me.notify = v.slice(0, 500); save(); return send(res, 200, {});
    }
    if (p === '/api/me/notify/test' && m === 'POST') {
      try { if (!(await pushTo(me.notify, 'GoatMediaStackarr test', 'Phone messages are working.'))) return send(res, 400, { error: 'Save an address first' }); }
      catch (e) { return send(res, 400, { error: e.message }); }
      return send(res, 200, {});
    }
    // Profile pictures: any signed-in person may see them (they show next to names); each person sets their own.
    if ((r = p.match(/^\/api\/avatar\/(\w+)$/)) && m === 'GET') {
      const u = userOf(r[1]); if (!u || !u.avatar) return send(res, 404, { error: 'Not found' });
      let buf; try { buf = fs.readFileSync(avFile(u)); } catch { return send(res, 404, { error: 'Not found' }); }
      res.writeHead(200, { 'Content-Type': u.avatar.t, 'Content-Length': buf.length, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" });
      return res.end(buf);
    }
    if (p === '/api/me/avatar' && m === 'PUT') {
      const b = await readBody(req), t = String(b.type || ''), magic = AVTYPES[t];
      let buf; try { buf = Buffer.from(String(b.data || '').replace(/^data:[\w/+.-]+;base64,/, ''), 'base64'); } catch { buf = Buffer.alloc(0); }
      if (!magic || buf.length < 64 || !magic.every((v, i) => buf[i] === v) || (t === 'image/webp' && buf.toString('latin1', 8, 12) !== 'WEBP')) return send(res, 400, { error: 'Pick a JPEG, PNG or WebP picture' });
      if (buf.length > 2e6) return send(res, 400, { error: 'That picture is too big. Pick one under 2 MB.' });
      fs.mkdirSync(AVD, { recursive: true }); fs.writeFileSync(avFile(me), buf, { mode: 0o600 });
      me.avatar = { t, v: Date.now() }; save(); audit(me.name, 'Changed their picture', ''); return send(res, 200, pubUser(me));
    }
    if (p === '/api/me/avatar' && m === 'DELETE') {
      try { fs.unlinkSync(avFile(me)); } catch {}
      delete me.avatar; save(); return send(res, 200, pubUser(me));
    }
    if (p === '/api/usage' && m === 'GET') return send(res, 200, await usageOf(me));
    if (p === '/api/me/plex' && m === 'DELETE') { if (me.role !== 'admin') return send(res, 403, { error: 'An admin unlinks Plex profiles under Users.' }); delete me.plex; save(); audit(me.name, 'Unlinked their Plex account', ''); return send(res, 200, pubUser(me)); }
    // Year in review: your own, or (admins) anyone's or everyone's.
    if (p === '/api/wrapped' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, now = new Date(), year = Math.round(+q.get('year')) || (now.getMonth() >= 10 ? now.getFullYear() : now.getFullYear() - 1), who = q.get('uid') || me.id;
      if (year < 2000 || year > now.getFullYear()) return send(res, 400, { error: 'Pick a year up to this one' });
      if (who !== me.id && me.role !== 'admin') return send(res, 403, { error: 'Only your own year' });
      const u = who === 'all' ? null : db.users.find(x => x.id === who); if (who !== 'all' && !u) return send(res, 404, { error: 'Not found' });
      const v = await wrapped(year, u);
      if (v.watch && v.sid) grant(me, v.sid, [...v.watch.topShows, ...v.watch.topMovies].map(x => x.thumb).filter(Boolean));
      return send(res, 200, { ...v, people: me.role === 'admin' ? db.users.map(x => ({ id: x.id, name: x.name })) : undefined });
    }
    // Pause (or resume) every download client at once: the "Pause all" button on a phone's download notification.
    if (p === '/api/downloads/all' && m === 'POST') {
      if (deny('control', 'control downloads')) return;
      const b = await readBody(req), op = b.op === 'resume' ? 'resume' : 'pause', done = [], failed = [];
      for (const s of db.services.filter(x => svcOk(me, x) && (x.type === 'qbittorrent' || isSab(x) || tclients.TYPES.includes(x.type)))) { try {
        delete qbListCache[s.id];
        if (isSab(s)) await sabGet(s, 'mode=' + op);
        else if (s.type === 'qbittorrent') { const n = op === 'pause' ? ['stop', 'pause'] : ['start', 'resume'];
          try { await qb(s, '/api/v2/torrents/' + n[0], { hashes: 'all' }); } catch (e) { if (!e.nf) throw e; await qb(s, '/api/v2/torrents/' + n[1], { hashes: 'all' }); } }
        else await tclients.clientFor(s).act(op, 'all', {});
        done.push(s.name);
      } catch (e) { failed.push(s.name + ': ' + e.message); } }
      audit(me.name, op === 'pause' ? 'Paused all downloads' : 'Resumed all downloads', done.join(', '));
      return send(res, 200, { op, done, failed });
    }
    if (p === '/api/suggestions' && m === 'GET') {
      if (me.kids) return send(res, 403, { error: 'Not for kids profiles' });
      const c = sugCfg(), l = (db.suggestions || []).slice();
      l.sort((a, b) => ((b.status === 'new') - (a.status === 'new')) || ((b.votes || []).length - (a.votes || []).length) || b.at - a.at);
      return send(res, 200, { items: l.map(x => sugOut(x, me)), repo: c.repo, names: !!c.names, ...(me.role === 'admin' ? { token: !!c.token } : {}) });
    }
    if (p === '/api/suggestions' && m === 'POST') {
      if (me.kids) return send(res, 403, { error: 'Not for kids profiles' });
      const b = await readBody(req), title = String(b.title || '').trim().slice(0, 120), body = String(b.body || '').trim().slice(0, 4000), kind = SUG_KINDS[b.kind] ? b.kind : 'feature';
      if (title.length < 4) return send(res, 400, { error: 'Give it a short title' });
      const l = db.suggestions || (db.suggestions = []);
      if (me.role !== 'admin' && l.filter(x => x.uid === me.id && Date.now() - x.at < DAY).length >= 10) return send(res, 429, { error: 'That is 10 today. Try again tomorrow.' });
      const x = { id: uid(), uid: me.id, user: me.name, title, body, kind, at: Date.now(), status: 'new', votes: [me.id] };
      l.push(x); if (l.length > 1000) l.splice(0, l.length - 1000); save();
      if (me.role !== 'admin') feed('@admins', 'report', 'New suggestion', `${me.name}: ${title}`, 'suggestions');
      return send(res, 200, sugOut(x, me));
    }
    if ((r = p.match(/^\/api\/suggestions\/(\w+)(?:\/(vote|github|link))?$/))) {
      const x = (db.suggestions || []).find(y => y.id === r[1]); if (!x || me.kids) return send(res, 404, { error: 'Not found' });
      if (r[2] === 'vote' && m === 'POST') { const v = x.votes || (x.votes = []), i = v.indexOf(me.id); if (i >= 0) v.splice(i, 1); else v.push(me.id); save(); return send(res, 200, sugOut(x, me)); }
      if (r[2] === 'link' && m === 'GET') { if (adminOnly()) return; return send(res, 200, { url: sugLink(x) }); }
      if (r[2] === 'github' && m === 'POST') {
        if (adminOnly()) return; if (x.issue) return send(res, 200, sugOut(x, me));
        try { await sugSend(x); } catch (e) { return send(res, 400, { error: e.message }); }
        save(); audit(me.name, 'Sent a suggestion to GitHub', `${x.title} → #${x.issue.number}`); return send(res, 200, sugOut(x, me));
      }
      if (!r[2] && m === 'PUT') {
        const b = await readBody(req);
        if (me.role !== 'admin' && x.uid !== me.id) return send(res, 403, { error: 'Only your own' });
        if (x.uid === me.id && x.status === 'new') { if (b.title != null && String(b.title).trim().length >= 4) x.title = String(b.title).trim().slice(0, 120); if (b.body != null) x.body = String(b.body).trim().slice(0, 4000); if (SUG_KINDS[b.kind]) x.kind = b.kind; }
        if (me.role === 'admin' && ['new', 'sent', 'done', 'declined'].includes(b.status)) x.status = b.status;
        if (me.role === 'admin' && typeof b.issue === 'string') { const n = b.issue.match(/\/issues\/(\d+)/) || b.issue.match(/^#?(\d+)$/); if (n) { x.issue = { number: +n[1], url: /^https:\/\/github\.com\//.test(b.issue) ? cut(b.issue, 300) : `https://github.com/${sugCfg().repo}/issues/${n[1]}` }; if (x.status === 'new') x.status = 'sent'; } }
        save(); return send(res, 200, sugOut(x, me));
      }
      if (!r[2] && m === 'DELETE') {
        if (me.role !== 'admin' && x.uid !== me.id) return send(res, 403, { error: 'Only your own' });
        db.suggestions = db.suggestions.filter(y => y !== x); save(); return send(res, 200, {});
      }
    }
    // Admins: the repository suggestions go to, a token that may open issues there, and whether names go with them.
    if (p === '/api/suggestsettings' && m === 'PUT') {
      if (adminOnly()) return;
      const b = await readBody(req), c = { ...sugCfg() };
      if (b.repo != null) { const rp = String(b.repo).trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$|\/$/g, ''); if (rp && !/^[\w.-]+\/[\w.-]+$/.test(rp)) return send(res, 400, { error: 'Write it as owner/repository' }); c.repo = rp || SUG_REPO; }
      if (typeof b.token === 'string' && b.token.trim()) c.token = b.token.trim().slice(0, 300);
      if (b.token === null) c.token = '';
      if (b.names != null) c.names = !!b.names;
      db.settings.suggest = c; save(); audit(me.name, 'Changed where suggestions go', c.repo);
      return send(res, 200, { repo: c.repo, token: !!c.token, names: c.names });
    }
    if (p === '/api/suggestions-all/github' && m === 'POST') {
      if (adminOnly()) return;
      const out = { sent: [], failed: [] };
      for (const x of (db.suggestions || []).filter(y => y.status === 'new' && !y.issue)) {
        try { await sugSend(x); out.sent.push({ title: x.title, url: x.issue.url }); } catch (e) { out.failed.push(x.title + ': ' + e.message); if (/token|reach|turned off/.test(e.message)) break; }
      }
      save(); if (out.sent.length) audit(me.name, 'Sent suggestions to GitHub', out.sent.length + ' issue(s)');
      return send(res, 200, out);
    }
    if (p === '/api/push' && m === 'GET') return send(res, 200, { key: vapidKeys().pub, devices: (db.pushSubs || []).filter(x => x.uid === me.id).map(x => ({ id: x.id, ua: x.ua, at: x.at, last: x.last || 0 })) });
    if (p === '/api/push/subscribe' && m === 'POST') {
      const b = await readBody(req), ep = String(b.endpoint || ''), k = b.keys || {};
      if (!/^https:\/\/[^\s]+$/.test(ep) && !(process.env.PUSH_TEST && /^http:\/\/127\.0\.0\.1:\d+\//.test(ep))) return send(res, 400, { error: 'That is not a push address' });
      try { if (WP.unb64u(k.p256dh).length !== 65 || WP.unb64u(k.auth).length < 16) throw 0; } catch { return send(res, 400, { error: 'The browser sent no keys' }); }
      const l = db.pushSubs || (db.pushSubs = []), old = l.find(x => x.endpoint === ep);
      const x = { id: old ? old.id : uid(), uid: me.id, endpoint: ep.slice(0, 1000), p256dh: String(k.p256dh).slice(0, 200), auth: String(k.auth).slice(0, 100), at: Date.now(), ua: cut(String(req.headers['user-agent'] || ''), 160) };
      db.pushSubs = [...l.filter(y => y.endpoint !== ep), x];
      const minel = db.pushSubs.filter(y => y.uid === me.id); if (minel.length > 10) db.pushSubs = db.pushSubs.filter(y => y !== minel[0]);   // ten browsers each at most
      save(); audit(me.name, 'Turned on notifications in a browser', x.ua.slice(0, 60)); return send(res, 200, { id: x.id });
    }
    if (p === '/api/push/unsubscribe' && m === 'POST') { const b = await readBody(req); db.pushSubs = (db.pushSubs || []).filter(x => !(x.uid === me.id && (x.endpoint === b.endpoint || x.id === b.id))); save(); return send(res, 200, {}); }
    if (p === '/api/notifications' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, after = Math.max(0, +q.get('after') || 0), f = db.feed || { n: 0, items: [] };
      const mine = f.items.filter(x => x.to === me.id || (x.to === '@admins' && me.role === 'admin'));
      return send(res, 200, { last: f.n, read: me.feedRead || 0, quiet: quietNow(me.quiet), items: mine.filter(x => x.id > after).slice(-60).reverse().map(({ to, ...x }) => x) });
    }
    if (p === '/api/notifications/read' && m === 'POST') { const b = await readBody(req); me.feedRead = Math.max(me.feedRead || 0, Math.min(+b.upTo || 0, (db.feed || {}).n || 0)); save(); return send(res, 200, { read: me.feedRead }); }
    if (p === '/api/notifications/test' && m === 'POST') { feed(me.id, 'test', 'Notifications work', 'This is how GoatMediaStackarr tells you things on this phone.', ''); return send(res, 200, {}); }
    if (p === '/api/updates' && m === 'GET') {
      const rel = DEMO ? null : await latestRelease(), dev = !/^\d+\.\d+\.\d+$/.test(VERSION);
      return send(res, 200, { server: VERSION, latest: rel ? rel.version : '', url: rel ? rel.url : '', apk: rel ? rel.apk : '', published: rel ? rel.published : '', notes: rel ? rel.notes : '',
        serverUpdate: !!rel && !dev && isNewer(rel.version, VERSION) && me.role === 'admin' });
    }
    if (p === '/api/me/dash' && m === 'PUT') {
      const b = await readBody(req), ok = a => (Array.isArray(a) ? a : []).filter(x => typeof x === 'string' && /^\w{1,20}$/.test(x)).slice(0, 20);
      me.dash = { order: ok(b.order), hidden: ok(b.hidden) }; save(); return send(res, 200, {});
    }
    if (p === '/api/auto' && m === 'POST') {
      if (deny('add', 'start searches')) return;
      const b = await readBody(req), s = arr(db.services.find(x => x.id === b.sid));
      if (!s || !+b.id || (b.scope === 'season' && !Number.isInteger(+b.season))) return send(res, 400, { error: 'Bad request' });
      await call(s, '/api/v3/command', { method: 'POST', body: JSON.stringify(s.type === 'sonarr'
        ? (b.scope === 'season' ? { name: 'SeasonSearch', seriesId: +b.id, seasonNumber: +b.season } : b.scope === 'series' ? { name: 'SeriesSearch', seriesId: +b.id } : { name: 'EpisodeSearch', episodeIds: [+b.id] }) : { name: 'MoviesSearch', movieIds: [+b.id] }) });
      return send(res, 200, {});
    }
    if (p === '/api/releases' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, s = arr(db.services.find(x => x.id === q.get('sid')));
      if (!s || !+q.get('id')) return send(res, 400, { error: 'Bad request' });
      // A whole season (season packs) when a season number is given with the series; otherwise one episode or movie.
      const season = q.get('season') != null && q.get('season') !== '' && Number.isInteger(+q.get('season')) && +q.get('season') >= 0 ? +q.get('season') : null;
      const what = s.type === 'sonarr' ? (season != null ? `seriesId=${+q.get('id')}&seasonNumber=${season}` : `episodeId=${+q.get('id')}`) : `movieId=${+q.get('id')}`;
      // The title's original language, for the sound-language marks (Settings → Download rules).
      const origP = (async () => { try {
        if (s.type === 'radarr') return ((await call(s, `/api/v3/movie/${+q.get('id')}`)).originalLanguage || {}).name || '';
        const sid0 = season != null ? +q.get('id') : (await call(s, `/api/v3/episode/${+q.get('id')}`)).seriesId;
        return ((await call(s, `/api/v3/series/${sid0}`)).originalLanguage || {}).name || '';
      } catch { return ''; } })();
      const rel = await call(s, `/api/v3/release?${what}`, { signal: AbortSignal.timeout(90000) });
      const orig = await origP, ap = LP.clean({}, db.settings.audioPref || {}), origOk = orig && orig !== 'Unknown' ? orig : '';
      // A page about the release, if the indexer gives one. Links that carry a key or passkey are left out, so no secret ever reaches the browser.
      const page = x => { for (const v of [x.infoUrl, x.guid]) { try { const u = new URL(String(v || '')); if (/^https?:$/.test(u.protocol) && !/(api_?key|passkey|token|secret|pass|auth|rsskey|key)=/i.test(u.search) && !u.username && !u.password) return u.href.slice(0, 600); } catch {} } return ''; };
      return send(res, 200, rel.map(x => ({ guid: x.guid, indexerId: x.indexerId, title: x.title, size: x.size, seeders: x.seeders || 0, leechers: x.leechers || 0,
        indexer: x.indexer, quality: ((x.quality || {}).quality || {}).name, age: x.age, rejected: !!x.rejected, why: (x.rejections || []).slice(0, 2).join('; '),
        langs: (x.languages || []).map(l => cut(l && l.name, 30)).filter(Boolean).slice(0, 6), link: page(x), protocol: x.protocol === 'usenet' ? 'usenet' : x.protocol === 'torrent' ? 'torrent' : '', group: cut(x.releaseGroup, 40) }))
        // The sound language (Settings → Download rules): copies with the original and every added language first,
        // then original-only, dubbed-only ones last.
        .map(x => { if (!ap.on) return x; const j = LP.judge(x, ap, origOk); return { ...x, sound: j.dub ? 'dub' : j.full ? 'full' : 'orig', missing: j.missing }; })
        .map(x => ({ ...x, rank: { full: 1, orig: 2, dub: 3 }[x.sound] || 2 }))
        .sort((a, b) => a.rejected - b.rejected || a.rank - b.rank || b.seeders - a.seeders).slice(0, 40).map(({ rank, ...x }) => ({ ...x, orig: origOk, want: ap.on && origOk ? LP.want(origOk, ap) : '' })));
    }
    if (p === '/api/grab' && m === 'POST') {
      if (deny('add', 'grab releases')) return;
      const b = await readBody(req), s = arr(db.services.find(x => x.id === b.sid));
      if (!s || !b.guid) return send(res, 400, { error: 'Bad request' });
      await call(s, '/api/v3/release', { method: 'POST', body: JSON.stringify({ guid: b.guid, indexerId: b.indexerId }) });
      return send(res, 200, {});
    }
    if (p === '/api/upcoming' && m === 'GET') {
      const gotIt = (x, tv) => { if (!x.hasFile) return false; const f = tv ? x.episodeFile : x.movieFile; return !(f && f.qualityCutoffNotMet); };
      const qs = new URL(req.url, 'http://x').searchParams, pd = v => { const d = new Date(v); return v && !isNaN(d) ? d : null; };
      const from = pd(qs.get('from')) || new Date(); let to = pd(qs.get('to')) || new Date(+from + 14 * 864e5);
      if (to < from || to - from > 70 * 864e5) to = new Date(+from + 14 * 864e5);
      const cal = [], queue = [], errors = [];
      const day = d => d.toISOString().slice(0, 10), z = n => String(n).padStart(2, '0');
      await Promise.all(db.services.filter(s => allowed(s) && (s.type === 'sonarr' || s.type === 'radarr')).map(async s => {
        const tv = s.type === 'sonarr';
        try {
          const [c, q] = await Promise.all([
            call(s, `/api/v3/calendar?start=${day(from)}&end=${day(to)}${tv ? '&includeSeries=true&includeEpisodeFile=true' : ''}`),
            call(s, `/api/v3/queue?page=1&pageSize=50&${tv ? 'includeSeries=true&includeEpisode=true' : 'includeMovie=true'}`)]);
          c.forEach(x => {
            // Already downloaded in the quality it should be: nothing left to wait for, so it is not "coming up".
            if (gotIt(x, tv)) return;
            const d = tv ? x.airDateUtc : [x.digitalRelease, x.physicalRelease, x.inCinemas].filter(v => v && v >= day(from)).sort()[0];
            if (d) {
              const o = tv ? x.series || {} : x, img = (o.images || []).find(i => i.coverType === 'poster') || {};
              cal.push({ date: d, sid: s.id, id: x.id, title: tv ? o.title : x.title,
                sub: tv ? `S${z(x.seasonNumber)}E${z(x.episodeNumber)} · ${x.title}` : 'Movie release',
                poster: img.remoteUrl || o.remotePoster, overview: x.overview || '', about: tv ? o.overview || '' : '' });
            }
          });
          (q.records || []).forEach(x => {
            const o = tv ? x.series || {} : x.movie || {}, img = (o.images || []).find(i => i.coverType === 'poster') || {};
            queue.push({ title: o.title || x.title, sub: x.title, status: x.status, timeleft: x.timeleft,
              progress: x.size ? 1 - x.sizeleft / x.size : 0, poster: img.remoteUrl || o.remotePoster,
              overview: tv ? (x.episode || {}).overview || '' : o.overview || '', about: tv ? o.overview || '' : '',
              meta: [x.protocol, x.indexer, x.downloadClient].filter(Boolean).join(' · ') });
          });
        } catch (e) { errors.push(s.name + ': ' + e.message); }
      }));
      return send(res, 200, { calendar: cal.sort((a, b) => a.date.localeCompare(b.date)), queue, errors });
    }
    const mbSvc = id => { const sv = db.services.find(x => x.id === id); return sv && allowed(sv) && ['lidarr', 'readarr'].includes(sv.type) ? sv : null; };
    const MB = { lidarr: { ent: 'artist', name: 'artistName', cmd: 'ArtistSearch', key: 'artistId', add: { monitor: 'all', searchForMissingAlbums: true } }, readarr: { ent: 'author', name: 'authorName', cmd: 'AuthorSearch', key: 'authorId', add: { monitor: 'all', searchForMissingBooks: true } } };
    const mbPoster = x => ((x.images || []).find(i => i.coverType === 'poster') || (x.images || [])[0] || {}).remoteUrl || '';
    if ((r = p.match(/^\/api\/media\/(\w+)\/library$/)) && m === 'GET') {
      const sv = mbSvc(r[1]); if (!sv) return send(res, 404, { error: 'Not found' }); const c = MB[sv.type];
      const [d, miss] = await Promise.all([call(sv, `/api/v1/${c.ent}`, { signal: AbortSignal.timeout(60000) }), call(sv, '/api/v1/wanted/missing?pageSize=1').catch(() => ({}))]);
      return send(res, 200, { missing: (miss && miss.totalRecords) || 0, items: (Array.isArray(d) ? d : []).map(x => { const t = x.statistics || {}, lidarr = sv.type === 'lidarr';
        return { id: x.id, title: x[c.name], overview: (x.overview || '').slice(0, 400), poster: mbPoster(x), monitored: !!x.monitored, genres: (x.genres || []).slice(0, 4), added: x.added || '',
          size: t.sizeOnDisk || 0, have: lidarr ? t.trackFileCount || 0 : t.bookFileCount || 0, total: lidarr ? t.trackCount || 0 : t.totalBookCount || t.bookCount || 0, count: lidarr ? t.albumCount || 0 : t.bookCount || 0 }; }) });
    }
    if ((r = p.match(/^\/api\/media\/(\w+)\/search$/)) && m === 'GET') {
      const sv = mbSvc(r[1]); if (!sv) return send(res, 404, { error: 'Not found' }); const c = MB[sv.type], term = new URL(req.url, 'http://x').searchParams.get('term') || '';
      const [found, folders, profiles, meta] = await Promise.all([call(sv, `/api/v1/${c.ent}/lookup?term=` + encodeURIComponent(term)), call(sv, '/api/v1/rootfolder'), call(sv, '/api/v1/qualityprofile'), call(sv, '/api/v1/metadataprofile').catch(() => [])]);
      return send(res, 200, { results: (Array.isArray(found) ? found : []).slice(0, 12).map(x => ({ title: x[c.name], overview: (x.overview || '').slice(0, 300), poster: mbPoster(x), added: !!x.id, raw: x })),
        folders: folders.map(x => ({ path: x.path })), profiles: profiles.map(x => ({ id: x.id, name: x.name })), meta: (Array.isArray(meta) ? meta : []).map(x => ({ id: x.id, name: x.name })) });
    }
    if ((r = p.match(/^\/api\/media\/(\w+)\/add$/)) && m === 'POST') {
      if (deny('add', 'add music or books')) return;
      const sv = mbSvc(r[1]), b = await readBody(req); if (!sv || !b.item) return send(res, 404, { error: 'Not found' }); const c = MB[sv.type];
      await call(sv, `/api/v1/${c.ent}`, { method: 'POST', body: JSON.stringify({ ...b.item, rootFolderPath: b.rootFolderPath, qualityProfileId: +b.qualityProfileId, metadataProfileId: +b.metadataProfileId || 1, monitored: true, addOptions: c.add }) });
      audit(me.name, 'Added', (b.item[c.name] || '') + ' to ' + sv.name); return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/media\/(\w+)\/(monitor|find)$/)) && m === 'POST') {
      if (deny('add', 'change this library')) return;
      const sv = mbSvc(r[1]), b = await readBody(req), id = +b.id; if (!sv || !(id > 0)) return send(res, 400, { error: 'Bad request' }); const c = MB[sv.type];
      if (r[2] === 'find') await call(sv, '/api/v1/command', { method: 'POST', body: JSON.stringify({ name: c.cmd, [c.key]: id }) });
      else { const it = await call(sv, `/api/v1/${c.ent}/${id}`); it.monitored = !!b.monitored; await call(sv, `/api/v1/${c.ent}/${id}`, { method: 'PUT', body: JSON.stringify(it) }); }
      return send(res, 200, {});
    }
    const bzSvc = id => svcOf(id, 'bazarr');
    if ((r = p.match(/^\/api\/bazarr\/(\w+)\/wanted$/)) && m === 'GET') {
      const sv = bzSvc(r[1]); if (!sv) return send(res, 404, { error: 'Not found' });
      const [e, mv] = await Promise.all([bz(sv, '/api/episodes/wanted?start=0&length=100').catch(x => ({ error: x.message })), bz(sv, '/api/movies/wanted?start=0&length=100').catch(x => ({ error: x.message }))]);
      if (e.error && mv.error) throw new Error(e.error);
      const miss = a => (a || []).map(l => ({ code: l.code2, name: l.name, forced: !!l.forced, hi: !!l.hi }));
      return send(res, 200, { episodes: ((e && e.data) || []).map(x => ({ id: x.sonarrEpisodeId, seriesId: x.sonarrSeriesId, title: x.seriesTitle, ep: x.episode_number, name: x.episodeTitle, missing: miss(x.missing_subtitles) })),
        movies: ((mv && mv.data) || []).map(x => ({ id: x.radarrId, title: x.title, missing: miss(x.missing_subtitles) })), total: ((e && e.total) || 0) + ((mv && mv.total) || 0) });
    }
    if ((r = p.match(/^\/api\/bazarr\/(\w+)\/search$/)) && m === 'POST') {
      if (deny('control', 'search for subtitles')) return;
      const sv = bzSvc(r[1]), b = await readBody(req); if (!sv || !(+b.id > 0) || !['episode', 'movie'].includes(b.kind)) return send(res, 400, { error: 'Bad request' });
      const langs = (Array.isArray(b.langs) ? b.langs : []).filter(l => /^[a-z]{2,3}$/i.test(l.code)).slice(0, 10); if (!langs.length) return send(res, 400, { error: 'No language to search for' });
      let ok = 0, bad = '';
      for (const l of langs) try {
        const form = new URLSearchParams(b.kind === 'episode' ? { seriesid: String(+b.seriesId), episodeid: String(+b.id), language: l.code, forced: String(!!l.forced), hi: String(!!l.hi) } : { radarrid: String(+b.id), language: l.code, forced: String(!!l.forced), hi: String(!!l.hi) });
        await bz(sv, b.kind === 'episode' ? '/api/episodes/subtitles' : '/api/movies/subtitles', { method: 'PATCH', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form }); ok++;
      } catch (e) { bad = e.message; }
      return send(res, ok ? 200 : 502, ok ? { found: ok, of: langs.length } : { error: bad || 'No subtitle was found' });
    }
    // Subtitles for one title: its language profile in Bazarr, what it has and what it is missing, and a search for the rest.
    if (p.startsWith('/api/subs') && ['/api/subs', '/api/subs/find'].includes(p)) {
      const q = new URL(req.url, 'http://x').searchParams, b = m === 'GET' ? {} : await readBody(req);
      const arrS = arr(db.services.find(x => x.id === (b.sid || q.get('sid')))), id = +(b.id || q.get('id')), kind = String(b.kind || q.get('kind') || '');
      const bs = db.services.find(x => x.type === 'bazarr' && allowed(x));
      if (!bs) return send(res, 404, { error: 'Add Bazarr in Settings to look after subtitles' });
      if (!arrS || !(id > 0) || !(arrS.type === 'radarr' ? kind === 'movie' : ['series', 'episode'].includes(kind))) return send(res, 400, { error: 'Bad request' });
      const lang = a => (a || []).map(l => ({ code: l.code2, name: l.name, forced: !!l.forced, hi: !!l.hi }));
      const form = o => ({ method: m === 'PUT' ? 'POST' : 'PATCH', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o) });
      let ep = null, seriesId = kind === 'series' ? id : 0;
      if (kind === 'episode') { ep = (((await bz(bs, `/api/episodes?episodeid%5B%5D=${id}`)) || {}).data || [])[0] || null; seriesId = ep ? +ep.sonarrSeriesId : 0; }
      if (m === 'GET' && p === '/api/subs') {
        const [pr, it] = await Promise.all([bz(bs, '/api/system/languages/profiles').catch(() => []),
          kind === 'movie' ? bz(bs, `/api/movies?radarrid%5B%5D=${id}`) : seriesId ? bz(bs, `/api/series?seriesid%5B%5D=${seriesId}`) : null]);
        const x = ((it || {}).data || [])[0];
        if (!x) return send(res, 200, { bazarr: bs.name, known: false, profiles: [], profile: null, have: [], missing: [] });
        const src = kind === 'series' ? null : kind === 'movie' ? x : ep;
        return send(res, 200, { bazarr: bs.name, known: true, profiles: (Array.isArray(pr) ? pr : (pr && pr.data) || []).map(y => ({ id: y.profileId, name: cut(y.name, 60) })), profile: x.profileId ?? null,
          have: src ? lang((src.subtitles || []).filter(y => y.path || y.code2)) : [], missing: src ? lang(src.missing_subtitles) : [], missingEps: kind === 'series' ? +x.episodeMissingCount || 0 : undefined, episodes: kind === 'series' ? +x.episodeFileCount || 0 : undefined });
      }
      if (m === 'PUT' && p === '/api/subs') {
        if (deny('add', 'change subtitle languages')) return;
        const pid = b.profile === null || b.profile === '' ? 'none' : String(+b.profile);
        if (kind === 'movie') await bz(bs, '/api/movies', form({ radarrid: String(id), profileid: pid }));
        else { if (!seriesId) return send(res, 404, { error: 'Bazarr does not know this show yet' }); await bz(bs, '/api/series', form({ seriesid: String(seriesId), profileid: pid })); }
        audit(me.name, 'subtitle languages', `${arrS.name} ${kind} ${id}: profile ${pid}`);
        return send(res, 200, {});
      }
      if (m === 'POST' && p === '/api/subs/find') {
        if (deny('control', 'search for subtitles')) return;
        if (kind === 'movie') await bz(bs, '/api/movies', form({ radarrid: String(id), action: 'search-missing' }));
        else if (kind === 'series') await bz(bs, '/api/series', form({ seriesid: String(id), action: 'search-missing' }));
        else {
          if (!ep) return send(res, 404, { error: 'Bazarr does not know this episode yet' });
          for (const l of (ep.missing_subtitles || []).slice(0, 10)) await bz(bs, '/api/episodes/subtitles', form({ seriesid: String(seriesId), episodeid: String(id), language: l.code2, forced: String(!!l.forced), hi: String(!!l.hi) }));
        }
        return send(res, 200, { started: true });
      }
      return send(res, 405, { error: 'Not allowed' });
    }
    if ((r = p.match(/^\/api\/sab\/(\w+)\/history$/)) && m === 'GET') {
      const sv = svcOf(r[1], 'sabnzbd'); if (!sv) return send(res, 404, { error: 'Not found' });
      const d = (await sab(sv, 'mode=history&limit=30')).history || {};
      return send(res, 200, (d.slots || []).map(h => ({ id: h.nzo_id, name: h.name, size: h.size, status: h.status, error: h.fail_message || '', cat: h.category || '', at: (+h.completed || 0) * 1000 })));
    }
    if ((r = p.match(/^\/api\/sab\/(\w+)\/history\/act$/)) && m === 'POST') {
      if (deny('control', 'control downloads')) return;
      const sv = svcOf(r[1], 'sabnzbd'), b = await readBody(req); if (!sv || !/^[\w-]{3,60}$/.test(b.id || '') || !['retry', 'delete'].includes(b.op)) return send(res, 400, { error: 'Bad request' });
      await sab(sv, b.op === 'retry' ? 'mode=retry&value=' + b.id : 'mode=history&name=delete&value=' + b.id); return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/sab\/(\w+)\/add$/)) && m === 'POST') {
      if (deny('add', 'add downloads')) return;
      const sv = svcOf(r[1], 'sabnzbd'), b = await readBody(req); if (!sv) return send(res, 404, { error: 'Not found' });
      if (sv.type === 'nzbget') {
        if (b.url && !/^https?:\/\//i.test(b.url)) return send(res, 400, { error: 'Enter a web address starting with http' });
        const buf = b.nzb ? Buffer.from(String(b.nzb), 'base64') : null; if (!b.url && !(buf && buf.length && buf.length <= 8e6)) return send(res, 400, { error: 'Choose an NZB file or enter an address' });
        await require('./lib/nzbget').nzbget(sv).add({ url: b.url, buf, name: b.nzb ? cut(String(b.name || 'upload.nzb').replace(/[^\w.\- ]/g, '_'), 120) : '', category: cut(b.category || '', 60) });
        audit(me.name, 'Added an NZB', b.name || b.url || ''); return send(res, 200, {});
      }
      const base = sv.url.replace(/\/+$/, '') + '/api?output=json&apikey=' + encodeURIComponent(sv.apiKey) + (b.category ? '&cat=' + encodeURIComponent(cut(b.category, 60)) : '');
      let x;
      if (b.url) { if (!/^https?:\/\//i.test(b.url)) return send(res, 400, { error: 'Enter a web address starting with http' }); x = await fetch(base + '&mode=addurl&name=' + encodeURIComponent(b.url), { signal: AbortSignal.timeout(20000) }); }
      else if (b.nzb) {
        const buf = Buffer.from(String(b.nzb), 'base64'); if (!buf.length || buf.length > 8e6) return send(res, 400, { error: 'That file is empty or too large' });
        const fd = new FormData(); fd.append('name', new Blob([buf], { type: 'application/x-nzb' }), cut(String(b.name || 'upload.nzb').replace(/[^\w.\- ]/g, '_'), 120));
        x = await fetch(base + '&mode=addfile', { method: 'POST', body: fd, signal: AbortSignal.timeout(30000) });
      } else return send(res, 400, { error: 'Choose an NZB file or enter an address' });
      const d = await x.json().catch(() => ({})); if (!x.ok || d.status === false) throw new Error(d.error || 'SABnzbd refused it');
      audit(me.name, 'Added an NZB', b.name || b.url || ''); return send(res, 200, {});
    }
    const presetSeries = async (sv, id, preset) => {
      const sr = await call(sv, `/api/v3/series/${id}`), eps = await call(sv, `/api/v3/episode?seriesId=${id}`), now = Date.now();
      const last = Math.max(0, ...(sr.seasons || []).map(z => z.seasonNumber).filter(n => n > 0));
      const want = e => preset === 'all' ? e.seasonNumber > 0 : preset === 'latest' ? e.seasonNumber === last : preset === 'future' ? Date.parse(e.airDateUtc || e.airDate || '') > now : false;
      const on = new Set(eps.filter(want).map(e => e.id));
      (sr.seasons || []).forEach(z => { z.monitored = eps.some(e => e.seasonNumber === z.seasonNumber && on.has(e.id)); });
      sr.monitored = preset !== 'none';
      await call(sv, `/api/v3/series/${id}`, { method: 'PUT', body: JSON.stringify(sr) });
      const yes = eps.filter(e => on.has(e.id)).map(e => e.id), no = eps.filter(e => !on.has(e.id)).map(e => e.id);
      if (yes.length) await call(sv, '/api/v3/episode/monitor', { method: 'PUT', body: JSON.stringify({ episodeIds: yes, monitored: true }) });
      if (no.length) await call(sv, '/api/v3/episode/monitor', { method: 'PUT', body: JSON.stringify({ episodeIds: no, monitored: false }) });
    };
    if (p === '/api/profiles' && m === 'GET') {
      const sv = arr(db.services.find(x => x.id === new URL(req.url, 'http://x').searchParams.get('sid'))); if (!sv) return send(res, 404, { error: 'Not found' });
      return send(res, 200, (await call(sv, '/api/v3/qualityprofile')).map(x => ({ id: x.id, name: x.name })));
    }
    if (p === '/api/bulk' && m === 'POST') {
      const b = await readBody(req), sv = arr(db.services.find(x => x.id === b.sid)), op = b.action, tv = sv && sv.type === 'sonarr';
      const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 300);
      if (!sv || !ids.length || !['monitor', 'unmonitor', 'profile', 'search', 'remove', 'preset', 'refresh'].includes(op)) return send(res, 400, { error: 'Bad request' });
      const key = tv ? 'seriesIds' : 'movieIds', edit = '/api/v3/' + (tv ? 'series' : 'movie') + '/editor', put = (o, method = 'PUT') => call(sv, edit, { method, body: JSON.stringify(o) });
      if (op === 'remove') { if (adminOnly()) return; await put({ [key]: ids, deleteFiles: !!b.deleteFiles, addImportExclusion: false }, 'DELETE'); }
      else {
        if (deny('add', 'change the library')) return;
        if (op === 'monitor' || op === 'unmonitor') await put({ [key]: ids, monitored: op === 'monitor' });
        else if (op === 'profile') { if (!(+b.qualityProfileId > 0)) return send(res, 400, { error: 'Pick a quality profile' }); await put({ [key]: ids, qualityProfileId: +b.qualityProfileId }); swrDrop('lib:' + sv.id); }
        else if (op === 'search') { if (tv) for (const id of ids.slice(0, 50)) await call(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify({ name: 'SeriesSearch', seriesId: id }) });
          else await call(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify({ name: 'MoviesSearch', movieIds: ids }) }); }
        // Refresh (like Sonarr's and Radarr's own): the details looked up again and the folder scanned for its files.
        else if (op === 'refresh') { if (tv) for (const id of ids.slice(0, 50)) await call(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify({ name: 'RefreshSeries', seriesId: id }) });
          else await call(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify({ name: 'RefreshMovie', movieIds: ids }) }); swrDrop('lib:' + sv.id); }
        else if (op === 'preset') { if (!tv || !['all', 'latest', 'future', 'none'].includes(b.preset)) return send(res, 400, { error: 'Bad request' }); for (const id of ids.slice(0, 100)) await presetSeries(sv, id, b.preset); }
      }
      audit(me.name, 'Bulk change', `${sv.name}: ${op}${op === 'preset' ? ' ' + b.preset : ''} on ${ids.length}`); return send(res, 200, { n: ids.length });
    }
    // ---------- Request limits: how many are left.
    if (p === '/api/me/limits' && m === 'GET') return send(res, 200, limitsOf(me) || { none: true });
    // ---------- Missing episodes (admins and people who may add to the library).
    if (p === '/api/gaps' && m === 'GET') {
      if (me.role !== 'admin' && !can('add')) return send(res, 403, { error: 'Not allowed' });
      const l = []; for (const sv of db.services.filter(x => x.type === 'sonarr' && allowed(x) && x.url && x.apiKey)) l.push(...await swr('gaps:' + sv.id, 30 * 60000, 6 * 3600e3, () => gapsOf(sv)).catch(() => []));
      return send(res, 200, { auto: !!((db.settings || {}).gaps || {}).auto, shows: l });
    }
    if (p === '/api/gaps/search' && m === 'POST') {
      if (me.role !== 'admin' && !can('add')) return send(res, 403, { error: 'Not allowed' });
      const b = await readBody(req), sv = db.services.find(x => x.id === b.sid && x.type === 'sonarr' && allowed(x)); if (!sv) return send(res, 404, { error: 'Pick a Sonarr' });
      const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(n => n > 0).slice(0, 500); if (!ids.length) return send(res, 400, { error: 'Nothing to search for' });
      await ext(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify({ name: 'EpisodeSearch', episodeIds: ids }) });
      swrDrop('gaps:' + sv.id); audit(me.name, 'Searched for missing episodes', `${ids.length} in ${sv.name}`); return send(res, 200, { n: ids.length });
    }
    // ---------- Leaving soon.
    // Home: titles about to be replaced by a better copy (now, soon). Not for kids profiles.
    if (p === '/api/upgrades/feed' && m === 'GET') {
      if (me.kids) return send(res, 200, { list: [] });
      const l = await upgradeFeed().catch(() => []);
      return send(res, 200, { list: l.filter(x => { const sv = db.services.find(z => z.id === x.sid); return sv && allowed(sv); }) });
    }
    if (p === '/api/leaving' && m === 'GET') {
      const r = leaveCfg();
      // A kids profile sees only what it may watch.
      const kidx = me.kids ? await libIndex().catch(() => null) : null, kidOk = x => !me.kids || kidCard(kidx, { type: x.tv ? 'tv' : 'movie', id: +String(x.key || '').split(':')[1] });
      return send(res, 200, { rules: me.role === 'admin' ? { ...r } : { on: r.on, warn: r.warn }, list: (db.leaving || []).filter(kidOk).map(x => ({ ...x })),
        kept: Object.entries(db.keep || {}).map(([key, v]) => ({ key, ...v })).slice(-200) });
    }
    if (p === '/api/leaving/keep' && m === 'POST') {
      const b = await readBody(req), key = String(b.key || ''); if (!/^(movie|tv):\d+$/.test(key)) return send(res, 400, { error: 'Bad request' });
      db.keep = db.keep || {};
      if (b.keep === false) { if (me.role !== 'admin' && (db.keep[key] || {}).uid !== me.id) return send(res, 403, { error: 'Only who kept it, or an admin' }); delete db.keep[key]; }
      else { const e = (db.leaving || []).find(x => x.key === key); db.keep[key] = { uid: me.id, by: me.name, at: Date.now(), title: e ? e.title : cut(String(b.title || ''), 200) }; db.leaving = (db.leaving || []).filter(x => x.key !== key);
        audit(me.name, 'Kept a title (leaving soon)', db.keep[key].title); }
      save(); return send(res, 200, { kept: b.keep !== false });
    }
    // ---------- Movie night intro (the app's player): trailers to show before a movie.
    if (p === '/api/me/cinema' && m === 'GET') return send(res, 200, { on: 'off', count: 1, ...(me.cinema || {}) });
    if (p === '/api/me/cinema' && m === 'PUT') { const b = await readBody(req); me.cinema = { on: ['off', 'on', 'weekends'].includes(b.on) ? b.on : 'off', count: +b.count === 2 ? 2 : 1 }; save(); return send(res, 200, me.cinema); }
    if (p === '/api/preroll' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, c = { on: 'off', count: 1, ...(me.cinema || {}) }, day = new Date().getDay();
      if (c.on === 'off' || (c.on === 'weekends' && ![5, 6, 0].includes(day))) return send(res, 200, { trailers: [] });
      return send(res, 200, { trailers: await prerollFor(me, q.get('tmdb') || '', c.count, q.get('title') || '').catch(() => []) });
    }
    // ---------- Live TV.
    if (p === '/api/livetv' && m === 'GET') {
      const c = liveCfg(), ch = await liveChannels().catch(() => []);
      return send(res, 200, { lists: c.lists.map(l => ({ id: l.id, name: l.name, url: me.role === 'admin' ? l.url : undefined, epg: me.role === 'admin' ? l.epg || '' : undefined, error: l.error || '', jfError: me.role === 'admin' ? l.jfError || '' : undefined })),
        suggested: me.role === 'admin' ? LIVE.SUGGESTED : [], channels: ch });
    }
    // For the app's Wake button (anyone signed in): the computer's network address to wake.
    // Streaming services: where a title streams in the house's country, and which of those the house pays for.
    if (p === '/api/wheretowatch' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, type = q.get('type') === 'tv' ? 'tv' : 'movie', id = +q.get('id');
      if (!(id > 0)) return send(res, 400, { error: 'Pick a movie or show' });
      const c = strCfg(), v = await streamingOf(type, id).catch(() => ({ region: c.region, link: '', services: [] }));
      const mine = v.services.filter(x => c.mine.includes(x.id)).map(x => x.name);
      return send(res, 200, { ...v, mine, ask: c.ask && mine.length > 0 });
    }
    // Screen time left today (for the app's banner).
    if (p === '/api/me/screen' && m === 'GET') return send(res, 200, me.screen && me.role !== 'admin' ? { on: true, ...screenOf(me) } : { on: false });
    // Scores: IMDb, Rotten Tomatoes and Metacritic.
    if (p === '/api/scores' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, type = q.get('type') === 'tv' ? 'tv' : 'movie', id = Math.round(+q.get('id')), imdb = String(q.get('imdb') || '');
      if (!(id > 0)) return send(res, 400, { error: 'Bad request' });
      try { return send(res, 200, { ...(await scoresOf(type, id, imdb)), omdb: !!omdbKey() }); } catch (e) { return send(res, e.code || 502, { error: e.message }); }
    }
    // Catch me up: where this person is in a show, and the last few episodes retold.
    if (p === '/api/catchup' && m === 'GET') {
      const id = Math.round(+new URL(req.url, 'http://x').searchParams.get('id'));
      if (!(id > 0)) return send(res, 400, { error: 'Bad request' });
      return send(res, 200, await catchUp(me, id));
    }
    // Spoiler-free mode, for this profile.
    if (p === '/api/me/spoilers' && m === 'PUT') { me.spoilerFree = !!(await readBody(req)).on || undefined; save(); return send(res, 200, { spoilerFree: !!me.spoilerFree }); }
    // The festival row on Home: the festival of these days, its movies here and some to ask for.
    // Indian films and shows on Home: new and popular, in Hindi, Tamil, Telugu and the other languages, from TMDB.
    if (p === '/api/home/indian' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, LANGS = ['hi', 'ta', 'te', 'ml', 'kn', 'pa', 'bn', 'mr'];
      const lang = LANGS.includes(q.get('lang')) ? q.get('lang') : 'hi', kind = q.get('kind') === 'tv' ? 'tv' : 'movie';
      if (!listKeys().tmdb && !DEMO) return send(res, 200, { tmdb: false, lang, kind, fresh: [], popular: [] });
      const get = (which) => swr(`in:${lang}:${kind}:${which}`, 12 * 3600e3, 7 * DAY, async () => {
        if (DEMO) { const t = ['Monsoon Express', 'Kesariya Nights', 'Saffron Skies', 'Second Innings', 'Desert Song', 'Winter Raag', 'The Last Ferry', 'Glass Meridian'];
          return t.map((t0, i) => which === 'popular' ? t[(i + 3) % t.length] : t0).map((title, i) => ({ id: 9500 + i + (which === 'popular' ? 20 : 0), title, name: title, poster_path: require('./lib/demo').svg(title, (i * 47 + (lang.charCodeAt(0) * 7)) % 360), vote_average: 6.5 + (i % 4) * 0.5, release_date: new Date(Date.now() - (i + 1) * 9 * 864e5).toISOString().slice(0, 10), first_air_date: new Date(Date.now() - (i + 1) * 9 * 864e5).toISOString().slice(0, 10), original_language: lang })); }
        const today = new Date().toISOString().slice(0, 10), from = new Date(Date.now() - 120 * DAY).toISOString().slice(0, 10), dk = kind === 'tv' ? 'first_air_date' : 'primary_release_date';
        const d = await lists.raw(`/discover/${kind}`, which === 'fresh'
          ? { with_original_language: lang, sort_by: 'popularity.desc', [dk + '.gte']: from, [dk + '.lte']: today, include_adult: 'false', ...(kind === 'movie' ? { with_release_type: '3|4|5' } : {}) }
          : { with_original_language: lang, sort_by: 'popularity.desc', 'vote_count.gte': kind === 'tv' ? '20' : '50', include_adult: 'false' });
        return ((d && d.results) || []).slice(0, 30);
      }).catch(() => []);
      const [fr, po] = await Promise.all([get('fresh'), get('popular')]), idx = await libIndex().catch(() => null);
      const cards = l => l.map(x => mediaCard(x, idx, kind)).filter(x => x && kidCard(idx, x)).map(({ votes, date, ...x }) => x).slice(0, 20);
      const fresh = cards(fr), seen = new Set(fresh.map(x => x.id));
      return send(res, 200, { tmdb: true, lang, kind, fresh, popular: cards(po).filter(x => !seen.has(x.id)) });
    }
    if (p === '/api/festival' && m === 'GET') {
      const f = wsCfg().festivals ? FEST.current(process.env.FEST_DATE ? new Date(process.env.FEST_DATE + 'T12:00:00') : new Date()) : null;
      if (!f) return send(res, 200, { on: false });
      const d = await swr('fest:' + f.id, 12 * 3600e3, 7 * DAY, async () => {
        if (!listKeys().tmdb) return [];
        const ids = await lists.keywords(f.keywords); if (!ids.length) return [];
        const l = await Promise.all([f.lang ? lists.byKeywords('movie', ids, f.lang).catch(() => null) : null, lists.byKeywords('movie', ids).catch(() => null)]);
        const seen = new Set(); return l.flatMap(x => (x && x.results) || []).filter(x => !seen.has(x.id) && seen.add(x.id)).slice(0, 40);
      }).catch(() => []);
      const idx = await libIndex().catch(() => null), cards = d.map(x => mediaCard(x, idx, 'movie')).filter(x => x && kidCard(idx, x)).map(({ votes, date, ...x }) => x);
      const have = cards.filter(x => x.available), more = me.kids || !can('request') ? [] : cards.filter(x => !x.available);
      return send(res, 200, { on: true, id: f.id, name: f.name, emoji: f.emoji, line: FEST.line(f), date: f.date, have: have.slice(0, 20), more: more.slice(0, 20), tmdb: !!listKeys().tmdb });
    }
    // Switch profile ("Who's watching?"), on a shared TV or phone: to a profile with a PIN (its PIN asked), or to a
    // kids profile (no PIN needed, when the admin allows that). Turned on by an admin.
    if (p === '/api/switch' && m === 'GET') {
      if (!wsCfg().switcher) return send(res, 200, { on: false, list: [] });
      return send(res, 200, { on: true, list: db.users.filter(u => u.id !== me.id && switchable(me, u)).map(u => ({ id: u.id, name: u.name, kids: !!u.kids, pin: !!u.pin })) });
    }
    if (p === '/api/switch' && m === 'POST') {
      if (!wsCfg().switcher) return send(res, 403, { error: 'Switching profiles is turned off (an admin turns it on in Settings, Users).' });
      const b = await readBody(req), t = db.users.find(u => u.id === b.id && u.id !== me.id);
      if (!t || !switchable(me, t)) return send(res, 404, { error: 'That profile cannot be switched to here' });
      // Wrong PINs are counted on the profile being switched to (not on this sign-in), so signing in again does not reset them.
      const bad = switchBad.get(t.id) || { n: 0, at: 0 }; if (Date.now() - bad.at > 600e3) bad.n = 0;
      if (bad.n >= 5) return send(res, 429, { error: 'Wrong PIN 5 times. Try again in 10 minutes.' });
      const needPin = t.pin && !(t.kids && wsCfg().kidsNoPin && !me.kids);
      if (needPin && !same(hash(String(b.pin || ''), t.pin.salt), t.pin.hash)) { bad.n++; bad.at = Date.now(); switchBad.set(t.id, bad); audit(me.name, 'Wrong PIN switching profile', 'to ' + t.name); return send(res, 400, { error: `Wrong PIN for ${t.name}` }); }
      switchBad.delete(t.id);
      sessions.delete(th(token)); audit(t.name, 'Switched profile', 'from ' + me.name);
      return login(res, t, 'switch');
    }
    // On the way to the library: everything Sonarr and Radarr are busy with (or one title's episodes, with sid and id).
    if (p === '/api/pipeline' && m === 'GET') {
      if (me.kids) return send(res, 403, { error: 'Not on a kids profile' });
      const q = new URL(req.url, 'http://x').searchParams, l = (await pipelineAll().catch(() => [])).filter(x => { const sv = db.services.find(y => y.id === x.sid); return sv && allowed(sv); });
      if (q.get('sid')) { const x = l.find(y => y.sid === q.get('sid') && y.id === +q.get('id')); return send(res, 200, x || { stage: 'done', eps: {}, parts: [] }); }
      const counts = Object.fromEntries(PIPE.STAGES.map(st => [st, l.filter(x => x.stage === st).length]));
      return send(res, 200, { counts, items: l.map(({ eps, ...x }) => x) });
    }
    if (p === '/api/power/wake-info' && m === 'GET') { const c = powerCfg(); return send(res, 200, { mac: c.mac || '', on: !!c.mac }); }
    if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
    // Streaming services, the settings: the country, and the services the house pays for.
    if (p === '/api/wheretowatch/settings' && m === 'GET') return send(res, 200, { ...strCfg(), providers: await strProviderList().catch(() => []), tmdb: !!listKeys().tmdb, seerr: !!db.services.find(x => x.type === 'seerr') });
    if (p === '/api/wheretowatch/settings' && m === 'PUT') {
      const b = await readBody(req), o = strCfg();
      db.settings.streaming = { region: /^[A-Z]{2}$/.test(String(b.region || '').toUpperCase()) ? String(b.region).toUpperCase() : o.region,
        mine: Array.isArray(b.mine) ? b.mine.map(Number).filter(n => n > 0).slice(0, 40) : o.mine, ask: 'ask' in b ? !!b.ask : o.ask };
      save(); audit(me.name, 'Changed streaming services', db.settings.streaming.mine.length + ' services'); return send(res, 200, strCfg());
    }
    // Tracker log-in reminders.
    if (p === '/api/logins' && m === 'GET') {
      const have = loginList(), sug = [];
      try { const { list } = await rkIndexers();
        for (const ix of list) { const pre = SEED.presetFor({ name: ix.name, sites: ix.sites }); if (!pre || !(pre.loginDays > 0) || have.some(x => ix.sites.includes(x.site))) continue;
          sug.push({ site: ix.sites[0] || pre.tracker, name: pre.name, days: pre.loginDays, url: 'https://' + (ix.sites[0] || pre.tracker) }); } } catch {}
      for (const pre of SEED.PRESETS.filter(x => x.loginDays > 0)) if (!sug.some(x => x.name === pre.name) && !have.some(x => x.site === pre.tracker)) sug.push({ site: pre.tracker, name: pre.name, days: pre.loginDays, url: 'https://' + pre.tracker, known: true });
      return send(res, 200, { list: have.map(x => ({ ...x, left: loginLeft(x) })), suggest: sug });
    }
    if (p === '/api/logins' && m === 'PUT') {
      const b = await readBody(req), old = loginList();
      const list = (Array.isArray(b.list) ? b.list : []).slice(0, 60).map(x => { const site = cut(String(x.site || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''), 120);
        const o = old.find(y => y.site === site) || {}; return { site, name: cut(String(x.name || site).trim(), 60) || site, days: Math.min(3650, Math.max(1, Math.round(+x.days) || 30)),
          url: /^https?:\/\//.test(String(x.url || '')) ? cut(String(x.url), 300) : 'https://' + site, last: o.last || Date.now(), told: o.told }; }).filter(x => x.site);
      db.settings.logins = list; save(); return send(res, 200, { list: list.map(x => ({ ...x, left: loginLeft(x) })) });
    }
    if (p === '/api/logins/done' && m === 'POST') {
      const b = await readBody(req), x = loginList().find(y => y.site === String(b.site || '')); if (!x) return send(res, 404, { error: 'Not found' });
      x.last = Date.now(); x.told = ''; save(); audit(me.name, 'Logged in to a tracker', x.name); return send(res, 200, { ...x, left: loginLeft(x) });
    }
    // Freeleech hunter.
    if (p === '/api/freeleech' && m === 'GET') return send(res, 200, { cfg: flCfg(), prowlarr: !!prowlarrOf(), trackers: Object.entries(flState()).map(([id, v]) => ({ id: +id, ...v })).sort((a, b) => (b.on - a.on) || String(a.name).localeCompare(b.name)), log: (db.flLog || []).slice(0, 30) });
    if (p === '/api/freeleech' && m === 'PUT') {
      const b = await readBody(req), o = flCfg();
      db.settings.flhunt = { on: 'on' in b ? !!b.on : o.on, minPct: Math.min(100, Math.max(50, Math.round(+b.minPct) || o.minPct)), max: Math.min(200, Math.max(5, Math.round(+b.max) || o.max)) };
      save(); return send(res, 200, flCfg());
    }
    if (p === '/api/freeleech/check' && m === 'POST') {
      if (!prowlarrOf()) return send(res, 400, { error: 'Add Prowlarr under Settings, Apps first.' });
      await flTick(true); return send(res, 200, { trackers: Object.entries(flState()).map(([id, v]) => ({ id: +id, ...v })) });
    }
    // Electricity.
    if (p === '/api/energy' && m === 'GET') {
      const c = ENERGY.clean((db.settings || {}).energy || {}), use = db.energyUse || {}, d = new Date(), prev = ENERGY.monthKey(new Date(d.getFullYear(), d.getMonth() - 1, 1));
      return send(res, 200, { cfg: c, now: ENERGY.project(use[ENERGY.monthKey()], c), last: use[prev] ? { key: prev, ...ENERGY.estimate(use[prev], c) } : null, sleepOn: powerCfg().on });
    }
    if (p === '/api/energy' && m === 'PUT') { db.settings.energy = ENERGY.clean({ ...((db.settings || {}).energy || {}), ...(await readBody(req)) }); save(); return send(res, 200, { cfg: db.settings.energy }); }
    // Monthly report: a past month (kept), or this month so far.
    if (p === '/api/report' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, d = new Date(), R = db.monthReports || (db.monthReports = {});
      const key = /^\d{4}-\d{2}$/.test(q.get('month') || '') ? q.get('month') : ENERGY.monthKey(d);
      let v = R[key];
      if (!v || q.get('fresh')) { const [y, mo] = key.split('-').map(Number); v = await buildReport(y, mo - 1); if (!v.partial) { R[key] = v; save(); } }
      return send(res, 200, { ...v, text: reportText(v), months: [...new Set([ENERGY.monthKey(d), ...Object.keys(R)])].sort().reverse() });
    }
    // Upgrades: what is below its profile's quality, and a search for better copies.
    if (p === '/api/upgrades' && m === 'GET') return send(res, 200, { apps: await upgradeList(30) });
    if (p === '/api/upgrades/search' && m === 'POST') {
      const b = await readBody(req), sv = db.services.find(x => x.id === b.sid && (x.type === 'radarr' || x.type === 'sonarr'));
      if (!sv) return send(res, 404, { error: 'Not found' });
      const tv = sv.type === 'sonarr', ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(n => n > 0).slice(0, 500);
      const cmd = ids.length ? (tv ? { name: 'EpisodeSearch', episodeIds: ids } : { name: 'MoviesSearch', movieIds: ids }) : { name: tv ? 'CutoffUnmetEpisodeSearch' : 'CutOffUnmetMoviesSearch', monitored: true };
      await call(sv, '/api/v3/command', { method: 'POST', body: JSON.stringify(cmd) });
      audit(me.name, 'Searched for upgrades', sv.name + (ids.length ? `: ${ids.length} title(s)` : ': everything below its quality'));
      return send(res, 200, { searching: ids.length || 'all' });
    }
    if (p === '/api/bin' && m === 'GET') {
      binSweep();
      const items = binList().slice().sort((a, b) => b.at - a.at).map(binPub);
      return send(res, 200, { days: binDays(), items, total: items.reduce((a, x) => a + x.size, 0) });
    }
    if (p === '/api/bin' && m === 'PUT') {
      const b = await readBody(req), d = Math.round(+b.days);
      if (!(d >= 0 && d <= 90)) return send(res, 400, { error: 'Keep things for 0 to 90 days' });
      db.settings.binDays = d; save(); binSweep(); audit(me.name, 'Changed the recycle bin', d ? `keeps things ${d} day${d === 1 ? '' : 's'}` : 'turned off');
      return send(res, 200, { days: binDays() });
    }
    if (p === '/api/bin' && m === 'DELETE') {
      const list = binList(), size = list.reduce((a, e) => a + e.size, 0);
      for (const e of list) { BIN.drop(e); try { fs.unlinkSync(path.join(BIN_DIR, e.id + '.torrent')); } catch {} }
      db.bin = []; save(); audit(me.name, 'Emptied the recycle bin', list.length + ' item(s)');
      return send(res, 200, { freed: size });
    }
    if ((r = p.match(/^\/api\/bin\/([a-z0-9]{8,40})(\/restore)?$/))) {
      const e = binList().find(x => x.id === r[1]); if (!e) return send(res, 404, { error: 'It is no longer in the recycle bin' });
      if (r[2] && m === 'POST') {
        try { await binRestore(e); } catch (err) { return send(res, 409, { error: err.plain ? err.message : 'Could not put it back: ' + err.message }); }
        audit(me.name, 'Put back from the recycle bin', e.name); return send(res, 200, { ok: true });
      }
      if (!r[2] && m === 'DELETE') {
        BIN.drop(e); try { fs.unlinkSync(path.join(BIN_DIR, e.id + '.torrent')); } catch {}
        db.bin = binList().filter(x => x !== e); save(); audit(me.name, 'Deleted for good from the recycle bin', e.name);
        return send(res, 200, { freed: e.size });
      }
    }
    // Request rules (Settings → Limits): which requests go through without an admin.
    if (p === '/api/reqrules' && m === 'GET') return send(res, 200, { rules: reqRules() });
    if (p === '/api/reqrules' && m === 'PUT') {
      const b = await readBody(req), ids = new Set(db.users.map(u => u.id));
      const rules = (Array.isArray(b.rules) ? b.rules : []).slice(0, 20).map(r => ({ id: /^\w{1,20}$/.test(r.id || '') ? r.id : uid(), name: cut(String(r.name || '').trim(), 60),
        kind: ['movie', 'tv'].includes(r.kind) ? r.kind : 'any', minRating: Math.min(10, Math.max(0, Math.round((+r.minRating || 0) * 10) / 10)), maxGb: Math.min(1e5, Math.max(0, Math.round(+r.maxGb || 0))),
        minYear: Math.min(2100, Math.max(0, Math.round(+r.minYear || 0))), users: (Array.isArray(r.users) ? r.users : []).filter(x => ids.has(x)).slice(0, 200) }));
      db.reqRules = { rules }; save(); audit(me.name, 'Request rules', rules.length + ' rule' + (rules.length === 1 ? '' : 's'));
      return send(res, 200, { rules });
    }
    if (p === '/api/throttle' && m === 'GET') { const t = db.settings.throttle || {}; return send(res, 200, { on: !!t.on, active: Object.keys(t.held || {}).length > 0 }); }
    if (p === '/api/fairshare' && m === 'GET') { const c = fsCfg(); return send(res, 200, { on: !!c.on, upMbps: +c.upMbps || 0, plex: c.plex !== false, streams: fsLive.streams, limit: fsLive.limit, at: fsLive.at }); }
    if (p === '/api/fairshare' && m === 'PUT') {
      const b = await readBody(req), c = { ...fsCfg() };
      if ('upMbps' in b) { const v = +b.upMbps; if (!(v >= 0 && v <= 100000)) return send(res, 400, { error: 'Give your internet upload speed in Mbps (from a speed test)' }); c.upMbps = Math.round(v * 10) / 10; }
      if ('plex' in b) c.plex = !!b.plex; if ('on' in b) c.on = !!b.on;
      if (c.on && !(c.upMbps > 0)) return send(res, 400, { error: 'Give your internet upload speed in Mbps first (from a speed test)' });
      // Two ways of slowing downloads for streams would fight: this one replaces "slow downloads while someone streams".
      if (c.on && (db.settings.throttle || {}).on) db.settings.throttle = { ...db.settings.throttle, on: false };
      db.settings.fairShare = c; save(); audit(me.name, 'Changed fair sharing of upload', `${c.on ? 'on' : 'off'}, upload ${c.upMbps || 0} Mbps`);
      fairShareTick().catch(() => {}); return send(res, 200, { ok: true });
    }
    if (p === '/api/throttle' && m === 'PUT') { const b = await readBody(req); if (b.on && fsCfg().on) return send(res, 400, { error: 'Fair sharing of upload is on and does this better: turn it off first' }); db.settings.throttle = { ...(db.settings.throttle || {}), on: !!b.on }; save(); audit(me.name, b.on ? 'Turned on slowing downloads during streams' : 'Turned off slowing downloads during streams', ''); return send(res, 200, {}); }
    if (p === '/api/weekly' && m === 'GET') { const w = db.settings.weekly || {}; return send(res, 200, { on: !!w.on, day: w.day ?? 0, hour: w.hour ?? 9, last: w.last || 0, everyone: !!w.everyone, people: personalFolk().length, mail: !!mailer() }); }
    if (p === '/api/weekly' && m === 'PUT') {
      const b = await readBody(req), o = db.settings.weekly || {}; const ev = 'everyone' in b ? !!b.everyone : !!o.everyone; db.settings.weekly = { on: !!b.on, everyone: ev, day: Math.min(6, Math.max(0, Math.round(+b.day) || 0)), hour: Math.min(23, Math.max(0, Math.round(+b.hour) || 0)), last: (o.on || o.everyone) || !(b.on || ev) ? o.last : Date.now() };
      save(); audit(me.name, 'Changed the weekly newsletter', b.on ? 'on' : 'off'); return send(res, 200, {});
    }
    if (p === '/api/weekly/send' && m === 'POST') { if (!((db.alerts || {}).channels || []).length) return send(res, 400, { error: 'Add an alert channel first' }); return send(res, 200, await sendNews(true)); }
    if (p === '/api/weekly/preview' && m === 'GET') { const n = await newsData(); return send(res, 200, { text: newsText(n), html: newsHtml(n, baseUrl()) }); }
    if ((r = p.match(/^\/api\/reports\/(\w+)\/resolve$/)) && m === 'POST') {
      const x = db.reports.find(y => y.id === r[1]); if (!x) return send(res, 404, { error: 'Not found' }); const was = x.status; x.status = 'done'; save();
      // The person who reported it hears (Home, and their linked chat).
      if (was !== 'done' && x.uid !== me.id) notifyUser(userOf(x.uid), 'Fixed: ' + x.title, 'The problem you reported with ' + x.title + ' has been looked at. Thanks for telling us!', 'reqstatus', 'requests');
      return send(res, 200, {});
    }
    // Every app's warnings in one list, errors first, each with what can be done about it from here.
    const ARRV = { sonarr: 'v3', radarr: 'v3', lidarr: 'v1', readarr: 'v1', prowlarr: 'v1' };
    const warnFix = (type, t) => !ARRV[type] ? '' : /indexer/i.test(t) && /unavailable|fail|error/i.test(t) ? 'indexers' : /download client/i.test(t) ? 'clients' : 'recheck';
    // Import a finished download by hand: what Sonarr and Radarr see in it, then import with the choices made.
    // Which download categories send "couldn't import" alerts (none ticked: all of them).
    if (p === '/api/import/alerts' && m === 'GET') { if (adminOnly()) return; return send(res, 200, { cats: db.settings.importAlertCats || [] }); }
    if (p === '/api/import/alerts' && m === 'PUT') { if (adminOnly()) return;
      const b = await readBody(req), cats = [...new Set((Array.isArray(b.cats) ? b.cats : []).map(c => cut(String(c), 80)).filter(Boolean))].slice(0, 50);
      db.settings.importAlertCats = cats; save(); audit(me.name, 'Changed import alerts', cats.length ? cats.join(', ') : 'every category');
      return send(res, 200, { cats });
    }
    if (p === '/api/import/look' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, arrs = db.services.filter(x => ['sonarr', 'radarr'].includes(x.type));
      if (!arrs.length) return send(res, 400, { error: 'Add Sonarr or Radarr first' });
      let look = {}, name = '', hint = '';
      if (q.get('qb')) {
        const s = db.services.find(x => x.id === q.get('qb') && x.type === 'qbittorrent'); if (!s || !/^[a-f0-9]{40}$/i.test(q.get('hash') || '')) return send(res, 400, { error: 'Bad request' });
        const t = ((await qb(s, '/api/v2/torrents/info?hashes=' + q.get('hash'))) || [])[0]; if (!t) return send(res, 404, { error: 'That download is gone' });
        look = { folder: t.content_path || t.save_path }; name = t.name; hint = arrHint(t.category);
      } else if (q.get('downloadId')) { look = { downloadId: cut(q.get('downloadId'), 100) }; name = cut(q.get('name'), 200); }
      else return send(res, 400, { error: 'Bad request' });
      const apps = [];
      for (const a of arrs.sort((x, y) => (y.type === hint) - (x.type === hint))) {
        if (q.get('sid') && a.id !== q.get('sid')) continue;
        try { apps.push({ sid: a.id, name: a.name, type: a.type, files: await importLook(a, look) }); } catch (e) { apps.push({ sid: a.id, name: a.name, type: a.type, files: [], error: cut(e.message, 200) }); }
      }
      return send(res, 200, { name, apps });
    }
    if (p === '/api/import' && m === 'POST') {
      const b = await readBody(req), sv = db.services.find(x => x.id === b.sid && ['sonarr', 'radarr'].includes(x.type)); if (!sv) return send(res, 404, { error: 'Pick Sonarr or Radarr' });
      const files = (Array.isArray(b.files) ? b.files : []).slice(0, 200);
      if (!files.length || files.some(f => typeof f.path !== 'string' || !f.path.startsWith('/') || !(+f.id > 0))) return send(res, 400, { error: 'Say which movie or show each file is' });
      const out = [];
      if (sv.type === 'sonarr') {
        // Episodes by season and number, looked up in the series.
        const eps = {}; for (const id of [...new Set(files.map(f => +f.id))]) eps[id] = await ext(sv, '/api/v3/episode?seriesId=' + id);
        for (const f of files) {
          let ids = (Array.isArray(f.episodeIds) ? f.episodeIds : []).map(Number).filter(n => n > 0);
          if (!ids.length && Number.isInteger(+f.season)) ids = (Array.isArray(f.episodes) ? f.episodes : [f.episode]).map(Number).map(n => ((eps[+f.id] || []).find(e => e.seasonNumber === +f.season && e.episodeNumber === n) || {}).id).filter(Boolean);
          if (!ids.length) return send(res, 400, { error: `Say which episode ${String(f.path).split('/').pop()} is` });
          out.push({ ...f, id: +f.id, episodeIds: ids });
        }
      } else files.forEach(f => out.push({ ...f, id: +f.id }));
      await importRun(sv, out, b.mode === 'move' ? 'move' : 'copy');
      audit(me.name, 'Imported a download by hand', `${out.length} file${out.length === 1 ? '' : 's'} → ${sv.name}`);
      return send(res, 200, { imported: out.length });
    }
    // File Browser's share links: what is shared, until when, how often it was downloaded; and removing one.
    if (p === '/api/fbshares' && m === 'GET') {
      if (adminOnly()) return;
      if (!fbOn()) return send(res, 404, { error: 'File Browser is not turned on' });
      let l; try { l = await fbApi('/api/shares'); } catch (e) { return send(res, 502, { error: e.message }); }
      const hits = db.settings.fbHits || {}, pub = baseUrl();
      return send(res, 200, { base: pub, shares: (Array.isArray(l) ? l : []).map(x => ({ hash: x.hash, path: x.path, expire: x.expire ? x.expire * 1000 : 0,
        password: !!(x.hasPassword || x.password_hash), downloads: (hits[x.hash] || {}).n || 0, last: (hits[x.hash] || {}).last || 0,
        expired: !!x.expire && x.expire * 1000 < Date.now() })).sort((a, b) => a.path.localeCompare(b.path)) });
    }
    if ((r = p.match(/^\/api\/fbshares\/([A-Za-z0-9_-]{6,})$/)) && m === 'DELETE') {
      if (adminOnly()) return;
      if (!fbOn()) return send(res, 404, { error: 'File Browser is not turned on' });
      try { await fbApi('/api/share/' + r[1], { method: 'DELETE' }); } catch (e) { return send(res, 502, { error: e.message }); }
      if (db.settings.fbHits) { delete db.settings.fbHits[r[1]]; save(); }
      audit(me.name, 'Removed a File Browser share link', r[1]); return send(res, 200, { ok: true });
    }
    if (p.startsWith('/api/dupes')) {
      if (adminOnly()) return;
      if (p === '/api/dupes' && m === 'GET') return send(res, 200, { ...dupState, total: dupState.groups.reduce((a, g) => a + g.extra, 0) });
      if (p === '/api/dupes/scan' && m === 'POST') { dupScan(); await new Promise(r => setTimeout(r, 50)); return send(res, 200, { running: true }); }
      if (p === '/api/dupes/remove' && m === 'POST') {
        const b = await readBody(req);
        // Only a file the last look found, and not one Sonarr or Radarr knows: nothing else can be deleted this way.
        if (b.path) {
          const g = dupState.groups.find(x => x.kind !== 'twice' && x.files.some(f => f.path === b.path && !f.tracked));
          if (!g) return send(res, 400, { error: 'Look for duplicates again first' });
          const be = binPut([b.path], { kind: 'files', name: cut(path.basename(b.path), 200), by: me.name, app: 'Duplicates', restore: {} });
          if (!be) try { fs.unlinkSync(b.path); } catch (e) { return send(res, 500, { error: 'Could not delete it: ' + e.code }); }
          g.files = g.files.filter(f => f.path !== b.path); g.extra = g.files.filter(f => !f.tracked).reduce((a, f) => a + f.size, 0);
          if (g.files.length < 2) dupState.groups = dupState.groups.filter(x => x !== g);
          audit(me.name, 'Deleted a duplicate copy', b.path); return send(res, 200, { ok: true });
        }
        const g = dupState.groups.find(x => x.kind === 'twice' && x.files.some(f => f.sid === b.sid && f.fileId === +b.fileId));
        const sv = g && db.services.find(x => x.id === b.sid && x.type === 'radarr');
        if (!g || !sv || g.files.length < 2) return send(res, 400, { error: 'Look for duplicates again first' });
        // Taken out of that Radarr with its file, and kept out (an import exclusion), so it is not downloaded again.
        const f = g.files.find(x => x.sid === b.sid && x.fileId === +b.fileId);
        const item = binDays() ? await call(sv, `/api/v3/movie/${f.movieId}`).catch(() => null) : null;
        const be = item && item.path && fs.existsSync(item.path) ? binPut([item.path], { kind: 'title', name: cut(item.title + (item.year ? ` (${item.year})` : ''), 200), by: me.name, sid: sv.id, app: sv.name, restore: { item } }) : null;
        try { await call(sv, `/api/v3/movie/${f.movieId}?deleteFiles=${!be}&addImportExclusion=true`, { method: 'DELETE' }); }
        catch (err) { if (be) { try { BIN.restore(be); } catch {} db.bin = binList().filter(x => x !== be); save(); } throw err; }
        g.files = g.files.filter(f => !(f.sid === b.sid && f.fileId === +b.fileId)); if (g.files.length < 2) dupState.groups = dupState.groups.filter(x => x !== g);
        audit(me.name, 'Deleted a duplicate copy', `${g.title} in ${sv.name}`); return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'Not found' });
    }
    if (p === '/api/warnings' && m === 'GET') {
      const out = [], add = (sv, level, text, extra = {}) => out.push({ sid: sv.id, app: sv.name, type: sv.type, level, text: cut(text, 400), ...extra });
      if (saveFail) add({ id: '', name: 'GoatMediaStackarr', type: 'goat' }, 'bad', saveFail.code === 'ENOSPC'
        ? `The disk with the settings folder (${DATA}) is full, so changes are not being saved. Free some space there: the recycle bin (Health) and old backups are good places to start.`
        : `The settings could not be saved to ${DATA} (${saveFail.code}). Changes are kept until the dashboard restarts.`);
      await Promise.all(db.services.map(async sv => { try {
        if (health[sv.id] && !health[sv.id].ok) return add(sv, 'bad', `${sv.name} is not answering.`, { fix: sv.managed ? 'restart' : '' });
        if (ARRV[sv.type]) for (const x of await ext(sv, `/api/${ARRV[sv.type]}/health`)) add(sv, x.type === 'error' ? 'bad' : 'warn', x.message || x.source, { wiki: /^https:\/\//.test(x.wikiUrl || '') ? cut(x.wikiUrl, 300) : '', fix: warnFix(sv.type, x.message || x.source) });
        else if (sv.type === 'bazarr') { const d = await ext(sv, '/api/system/health'); for (const x of (d && d.data) || []) add(sv, 'warn', [x.object, x.issue].filter(Boolean).join(': ')); }
        else if (isSab(sv)) { const d = await sabGet(sv, 'mode=warnings'); for (const x of ((d && d.warnings) || []).slice(-5)) add(sv, /error/i.test(x.type || '') ? 'bad' : 'warn', typeof x === 'string' ? x : x.text || ''); }
        else if (sv.type === 'qbittorrent') { const d = await qb(sv, '/api/v2/transfer/info'); if (d && d.connection_status === 'firewalled') add(sv, 'warn', 'qBittorrent is firewalled: other people cannot connect to it, so torrents are slower. Open the incoming port (or turn on port forwarding in the VPN).');
          else if (d && d.connection_status === 'disconnected') add(sv, 'bad', 'qBittorrent has no connection to the internet.'); }
      } catch {} }));
      // Finished torrents that have not met their tracker's seeding rule and are not seeding (paused, stopped, failed).
      if (seedCfg().rules.length || seedCfg().other) { const st = (await ratioItems().catch(() => [])).filter(x => x.stopped);
        for (const x of st.slice(0, 5)) add({ id: x.sid, name: x.app, type: 'qbittorrent' }, 'warn', `"${x.name}" is not seeding but still needs ${x.need} for ${x.host}. Removing it before then can count as a hit and run. Resume it under Downloads.`, {});
        if (st.length > 5) add({ id: st[0].sid, name: st[0].app, type: 'qbittorrent' }, 'warn', `${st.length - 5} more torrents are not seeding but have not met their tracker's seeding rule yet. See Downloads → Ratio and seeding.`, {}); }
      if (GOAT_MANAGED && csOn()) { const ps = csPaused(); if (ps.length) {
        const pr = db.services.find(x => x.type === 'prowlarr'); let names = {};
        if (pr && ps.some(x => !x.name)) try { for (const x of await ext(pr, '/api/v1/indexer')) names[x.id] = x.name; } catch {}
        const when = t => new Date(t).toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
        for (const x of ps) add({ id: 'cross-seed', name: 'cross-seed', type: 'cross-seed' }, 'warn',
          `${x.name || names[x.ix] || 'A tracker'} is paused until ${when(x.until)}, so new torrents are not searched there: it ${x.status === 'RATE_LIMITED' ? 'said "too many requests"' : 'answered a search with an error'}. ${x.status === 'RATE_LIMITED' ? 'Wait, or raise its limits in Prowlarr; ' : 'Check it in Prowlarr (Test); '}restarting cross-seed starts it again now.`, { fix: 'restart' });
      } }
      const ord = { bad: 0, warn: 1 };
      return send(res, 200, out.sort((a, b) => ord[a.level] - ord[b.level] || a.app.localeCompare(b.app)));
    }
    if (p === '/api/warnings/fix' && m === 'POST') {
      const b = await readBody(req);
      if (b.sid === 'cross-seed' && b.fix === 'restart' && GOAT_MANAGED) { const r2 = await goatControl({ cmd: 'restart', engine: 'cross-seed' }); audit(me.name, 'Restarted an app', 'cross-seed'); return send(res, r2.ok ? 200 : 500, r2.ok ? { done: 'Restarting cross-seed: every tracker is searched again' } : { error: r2.error || 'Could not restart it' }); }
      const sv = db.services.find(x => x.id === b.sid); if (!sv) return send(res, 404, { error: 'Not found' });
      const v = ARRV[sv.type];
      if (b.fix === 'restart' && sv.managed) { const r2 = await goatControl({ cmd: 'restart', engine: sv.managed }); audit(me.name, 'Restarted an app', sv.name); return send(res, r2.ok ? 200 : 500, r2.ok ? { done: 'Restarting ' + sv.name } : { error: r2.error }); }
      if (!v) return send(res, 400, { error: 'Nothing to do for this one here' });
      if (b.fix === 'indexers') await ext(sv, `/api/${v}/indexer/testall`, { method: 'POST', body: '{}' }).catch(() => null);
      else if (b.fix === 'clients') await ext(sv, `/api/${v}/downloadclient/testall`, { method: 'POST', body: '{}' }).catch(() => null);
      else if (b.fix !== 'recheck') return send(res, 400, { error: 'Bad request' });
      await ext(sv, `/api/${v}/command`, { method: 'POST', body: JSON.stringify({ name: 'CheckHealth' }) }).catch(() => null);
      audit(me.name, 'Checked app warnings again', sv.name);
      return send(res, 200, { done: b.fix === 'indexers' ? 'Indexers tested again; failing ones are tried now' : b.fix === 'clients' ? 'Download clients tested again' : 'Checking again' });
    }
    if (p === '/api/libhealth' && m === 'GET') {
      const out = await Promise.all(db.services.filter(x => ['sonarr', 'radarr', 'lidarr', 'readarr', 'prowlarr'].includes(x.type)).map(async sv => {
        const v = ['sonarr', 'radarr'].includes(sv.type) ? 'v3' : 'v1', o = { id: sv.id, name: sv.name, type: sv.type, issues: [], disks: [], queue: [], missing: null };
        try {
          const [h, d, q, w] = await Promise.all([ext(sv, `/api/${v}/health`), v === 'v3' ? ext(sv, '/api/v3/diskspace').catch(() => []) : [], v === 'v3' ? ext(sv, '/api/v3/queue?page=1&pageSize=50').catch(() => null) : null,
            sv.type === 'prowlarr' ? null : ext(sv, `/api/${v}/wanted/missing?pageSize=1`).catch(() => null)]);
          o.issues = (Array.isArray(h) ? h : []).map(x => ({ level: x.type === 'error' ? 'bad' : 'warn', text: x.message || x.source }));
          o.disks = (Array.isArray(d) ? d : []).filter(x => x.totalSpace > 0).map(x => ({ path: x.path, label: DISK_NAMES[String(x.path).replace(/\/+$/, '') || '/'] || '', free: x.freeSpace, total: x.totalSpace })).map(x => ({ ...x, fc: diskFc(x) }))
            .sort((p, q) => DISK_ORDER.indexOf(p.label) - DISK_ORDER.indexOf(q.label));
          o.queue = ((q && q.records) || []).filter(x => ['warning', 'error'].includes(x.trackedDownloadStatus) || x.status === 'warning').slice(0, 10).map(x => ({ title: x.title, downloadId: x.downloadId || '', message: ((x.statusMessages || [])[0] || {}).messages ? x.statusMessages[0].messages[0] : x.errorMessage || 'Needs attention' }));
          o.missing = w && w.totalRecords != null ? w.totalRecords : null; o.ok = true;
        } catch (e) { o.ok = false; o.error = e.message; }
        return o;
      }));
      return send(res, 200, out);
    }
    if ((r = p.match(/^\/api\/jackett\/(\w+)\/catalog$/)) && m === 'GET') {
      const s = svcOf(r[1], 'jackett'); if (!s) return send(res, 404, { error: 'Not found' });
      const l = await jkList(s, false);
      return send(res, 200, (Array.isArray(l) ? l : []).map(x => ({ id: String(x.id), name: String(x.name || x.id), type: String(x.type || ''), language: String(x.language || ''), desc: String(x.description || '').slice(0, 200) }))
        .sort((a, b) => a.name.localeCompare(b.name)));
    }
    if ((r = p.match(/^\/api\/jackett\/(\w+)\/indexers\/([\w.-]+)\/config$/))) {
      const s = svcOf(r[1], 'jackett'); if (!s) return send(res, 404, { error: 'Not found' });
      const path = '/' + encodeURIComponent(r[2]) + '/config'; let cur;
      try { cur = await jk(s, path); } catch (e) { return send(res, 502, { error: [400, 401, 403, 404].includes(e.code) ? (s.pass ? 'Jackett would not open this indexer\'s settings (' + e.code + '). Check the admin password saved in Settings, Apps, Jackett.'
        : 'Jackett would not open this indexer\'s settings for GoatMediaStackarr (' + e.code + '). If Jackett has an admin password, add it in Settings, Apps, Jackett, then try again. Otherwise add this one in Jackett\'s own page.') : e.message }); }
      if (m === 'GET') return send(res, 200, (Array.isArray(cur) ? cur : []).map(jkField).filter(Boolean));
      if (m === 'POST') {
        const b = await readBody(req), vals = b.values && typeof b.values === 'object' ? b.values : {};
        const merged = (Array.isArray(cur) ? cur : []).map(f => JK_EDIT.includes(f.type) && Object.prototype.hasOwnProperty.call(vals, f.id) ? { ...f, value: jkCoerce(f, vals[f.id]) } : f);
        await jk(s, path, { method: 'POST', body: JSON.stringify(merged), timeout: 60000 });
        audit(me.name, 'Added indexer to Jackett', r[2]); return send(res, 200, { ok: true });
      }
    }
    if ((r = p.match(/^\/api\/jackett\/(\w+)\/indexers\/([\w.-]+)$/)) && m === 'DELETE') {
      const s = svcOf(r[1], 'jackett'); if (!s) return send(res, 404, { error: 'Not found' });
      await jk(s, '/' + encodeURIComponent(r[2]), { method: 'DELETE' }); audit(me.name, 'Removed indexer from Jackett', r[2]); return send(res, 200, {});
    }
    const prowSchema = async sv => { const l = await ext(sv, '/api/v1/indexer/schema'); return Array.isArray(l) ? l : []; };
    const prowKey = x => String(x.definitionName || x.name || '');
    if ((r = p.match(/^\/api\/prowlarr\/(\w+)\/catalog$/)) && m === 'GET') {
      const sv = svcOf(r[1], 'prowlarr'); if (!sv) return send(res, 404, { error: 'Not found' });
      return send(res, 200, (await prowSchema(sv)).map(x => ({ id: prowKey(x), name: String(x.name || x.definitionName || ''), type: String(x.privacy || ''), protocol: String(x.protocol || ''), language: String(x.language || ''), desc: String(x.description || '').slice(0, 200) }))
        .filter(x => x.id).sort((a, b) => a.name.localeCompare(b.name)));
    }
    if ((r = p.match(/^\/api\/prowlarr\/(\w+)\/catalog\/([^/]+)\/fields$/)) && m === 'GET') {
      const sv = svcOf(r[1], 'prowlarr'); if (!sv) return send(res, 404, { error: 'Not found' });
      const it = (await prowSchema(sv)).find(x => prowKey(x) === decodeURIComponent(r[2])); if (!it) return send(res, 404, { error: 'That indexer is not in Prowlarr\'s list' });
      // Some lists come from Prowlarr only when asked (the site's addresses for "Base URL", for one): fill them in.
      for (const f of it.fields || []) if (f.type === 'select' && !(f.selectOptions || []).length) {
        if (f.name === 'baseUrl' && Array.isArray(it.indexerUrls) && it.indexerUrls.length) f.selectOptions = it.indexerUrls.map(u => ({ value: u, name: u }));
        else if (f.selectOptionsProviderAction) try {
          const d = await ext(sv, '/api/v1/indexer/action/' + encodeURIComponent(f.selectOptionsProviderAction), { method: 'POST', body: JSON.stringify(it), signal: AbortSignal.timeout(20000) });
          f.selectOptions = ((d && d.options) || []).map(o => ({ value: o.value, name: o.name || o.value }));
        } catch {}
        if (f.name === 'baseUrl' && (f.selectOptions || []).length && !f.value) f.value = f.selectOptions[0].value;
      }
      return send(res, 200, { name: String(it.name || ''), fields: (it.fields || []).filter(f => !f.advanced && f.hidden !== 'hidden' && f.type !== 'info' && f.name && f.name !== 'definitionFile')
        .map(f => ({ id: String(f.name), type: ['password', 'checkbox', 'select', 'number'].includes(f.type) ? f.type : 'textbox', name: String(f.label || f.name).slice(0, 200), help: String(f.helpText || '').replace(/<[^>]*>/g, ' ').slice(0, 300),
          value: f.type === 'checkbox' ? !!f.value : Array.isArray(f.value) ? f.value.join(', ') : String(f.value == null ? '' : f.value).slice(0, 2000),
          options: f.type === 'select' ? (f.selectOptions || []).map(o => [String(o.value), String(o.name)]) : undefined })) });
    }
    if ((r = p.match(/^\/api\/prowlarr\/(\w+)\/indexers$/)) && m === 'POST') {
      const sv = svcOf(r[1], 'prowlarr'); if (!sv) return send(res, 404, { error: 'Not found' });
      const b = await readBody(req), it = (await prowSchema(sv)).find(x => prowKey(x) === String(b.def));
      if (!it) return send(res, 404, { error: 'That indexer is not in Prowlarr\'s list' });
      const vals = b.values && typeof b.values === 'object' ? b.values : {}, prof = await ext(sv, '/api/v1/appprofile').catch(() => []);
      it.name = String(b.name || it.name || '').trim().slice(0, 100) || it.name; it.enable = true; it.priority = 25; it.tags = [];
      it.appProfileId = Array.isArray(prof) && prof[0] ? prof[0].id : 1;
      it.fields = (it.fields || []).map(f => !Object.prototype.hasOwnProperty.call(vals, f.name) || f.hidden === 'hidden' ? f
        : { ...f, value: f.type === 'checkbox' ? vals[f.name] === true : f.type === 'number' ? (+vals[f.name] || 0) : String(vals[f.name] == null ? '' : vals[f.name]).slice(0, 2000) });
      let out; try { out = await ext(sv, '/api/v1/indexer' + (b.force === true ? '?forceSave=true' : ''), { method: 'POST', body: JSON.stringify(it), signal: AbortSignal.timeout(90000) }); } catch (e) { return send(res, 502, { error: e.message }); }
      audit(me.name, 'Added indexer to Prowlarr', it.name); return send(res, 200, { id: out && out.id });
    }
    if ((r = p.match(/^\/api\/prowlarr\/(\w+)\/indexers\/(\d+)$/)) && m === 'DELETE') {
      const sv = svcOf(r[1], 'prowlarr'); if (!sv) return send(res, 404, { error: 'Not found' });
      await ext(sv, '/api/v1/indexer/' + r[2], { method: 'DELETE' }); audit(me.name, 'Removed indexer from Prowlarr', 'number ' + r[2]); return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/prowlarr\/(\w+)\/indexers$/)) && m === 'GET') {
      const sv = svcOf(r[1], 'prowlarr'); if (!sv) return send(res, 404, { error: 'Not found' });
      const [ix, stt, h] = await Promise.all([ext(sv, '/api/v1/indexer'), ext(sv, '/api/v1/indexerstatus').catch(() => []), ext(sv, '/api/v1/health').catch(() => [])]), bad = {}; (Array.isArray(stt) ? stt : []).forEach(x => { bad[x.indexerId] = x; });
      return send(res, 200, { health: (Array.isArray(h) ? h : []).map(x => x.message), indexers: ix.map(x => { const b = bad[x.id], blocked = b && b.disabledTill && Date.parse(b.disabledTill) > Date.now();
        return { id: x.id, name: x.name, protocol: x.protocol, enabled: !!x.enable, priority: x.priority, status: !x.enable ? 'disabled' : blocked ? 'failing' : 'ok', until: blocked ? b.disabledTill : '' }; }) });
    }
    if ((r = p.match(/^\/api\/prowlarr\/(\w+)\/indexers\/(\d+|all)\/test$/)) && m === 'POST') {
      const sv = svcOf(r[1], 'prowlarr'); if (!sv) return send(res, 404, { error: 'Not found' });
      if (r[2] === 'all') { const l = await ext(sv, '/api/v1/indexer/testall', { method: 'POST', signal: AbortSignal.timeout(120000) }); return send(res, 200, (Array.isArray(l) ? l : []).map(x => ({ id: x.id, ok: !!x.isValid, error: ((x.validationFailures || [])[0] || {}).errorMessage || '' }))); }
      const ix = await ext(sv, '/api/v1/indexer/' + r[2]);
      try { await ext(sv, '/api/v1/indexer/test', { method: 'POST', body: JSON.stringify(ix), signal: AbortSignal.timeout(60000) }); return send(res, 200, { ok: true }); }
      catch (e) { return send(res, 200, { ok: false, error: e.message }); }
    }
    if ((r = p.match(/^\/api\/media\/(\w+)\/(\d+)$/)) && m === 'DELETE') {
      const sv = mbSvc(r[1]); if (!sv) return send(res, 404, { error: 'Not found' }); const c = MB[sv.type];
      await call(sv, `/api/v1/${c.ent}/${r[2]}?deleteFiles=${new URL(req.url, 'http://x').searchParams.get('files') === '1'}`, { method: 'DELETE' }); audit(me.name, 'Removed from library', sv.name + ' item ' + r[2]); return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/unraid\/(\w+)\/docker$/)) && m === 'POST') {
      const b = await readBody(req), s = svcOf(r[1], 'unraid');
      if (!s || !['start', 'stop', 'restart', 'update', 'updateAll'].includes(b.action) || (b.action !== 'updateAll' && !/^[\w:.\-]+$/.test(b.id || ''))) return send(res, 400, { error: 'Bad request' });
      const run = (a, ms) => gql(s, `mutation { docker { ${a}(id: ${JSON.stringify(b.id)}) { id } } }`, ms);
      // Updating pulls the new image and recreates the container, which can take a few minutes.
      const old = e => /Cannot query field|Unknown (field|argument)/i.test(e.message) ? Object.assign(new Error('This Unraid cannot update containers from here yet. Update Unraid (7.2 or newer) or its Unraid Connect plugin, or use the Docker tab.'), { status: 400 }) : e;
      try {
        if (b.action === 'restart') { await run('stop'); await run('start'); }
        else if (b.action === 'update') await run('updateContainer', 600000);
        else if (b.action === 'updateAll') await gql(s, 'mutation { docker { updateAllContainers { id } } }', 1800000);
        else await run(b.action);
      } catch (e) { const x = old(e); if (x.status) return send(res, 400, { error: x.message }); throw x; }
      if (/^update/.test(b.action)) audit(me.name, b.action === 'updateAll' ? 'Updated every container with an update' : 'Updated a container', s.name + (b.id ? ' ' + b.id : ''));
      return send(res, 200, {});
    }
    // The Stack page's Wizarr panel: set it up again now (and what happened last time).
    if (p === '/api/goat/wizarr/setup' && m === 'POST') { if (adminOnly()) return; return send(res, 200, (await wizarrAuto(true)) || { error: 'Wizarr is not running here' }); }
    if (p === '/api/goat/wizarr/setup' && m === 'GET') { if (adminOnly()) return; return send(res, 200, wzLast.out || {}); }
    if (p === '/api/services' && m === 'POST') {
      const b = await readBody(req);
      if (!b.name || !/^https?:\/\//.test(b.url || '')) return send(res, 400, { error: 'Enter a name and an address starting with http:// or https://' });
      if (!KINDS.includes(b.type)) return send(res, 400, { error: 'Pick an app type' });
      const s = { id: uid(), type: b.type, name: b.name, url: b.url, apiKey: b.apiKey || '', user: b.user || '', pass: b.pass || '' };
      db.services.push(s); save(); audit(me.name, 'Added an app', s.name); return send(res, 200, pubSvc(s));
    }
    if ((r = p.match(/^\/api\/services\/(\w+)$/)) && m === 'DELETE') {
      const gone = db.services.find(s => s.id === r[1]); if (gone) audit(me.name, 'Removed an app', gone.name);
      db.services = db.services.filter(s => s.id !== r[1]);
      db.users.forEach(u => u.access = u.access.filter(a => a !== r[1])); save(); return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/users\/(\w+)\/password$/)) && m === 'POST') {
      const u = db.users.find(x => x.id === r[1]), b = await readBody(req);
      if (!u) return send(res, 404, { error: 'Not found' });
      if ((b.password || '').length < 8) return send(res, 400, { error: 'Password must be 8+ characters' });
      u.salt = uid(); u.hash = hash(b.password, u.salt); delete u.reset; save(); audit(me.name, 'Reset a password', u.name);
      for (const [k, v] of sessions) if (v.uid === u.id && k !== th(token)) sessions.delete(k);
      saveSess(); return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/requests\/(\w+)\/(approve|decline)$/)) && m === 'POST') {
      const x = db.requests.find(y => y.id === r[1]);
      if (!x || x.status !== 'pending') return send(res, 404, { error: 'Request not found' });
      if (r[2] === 'approve') { try { await approveReq(x, seerrAdd); } catch (e) { return send(res, 400, { error: e.message }); } }
      else { x.status = 'declined'; x.stage = 'declined'; }
      save(); audit(me.name, r[2] === 'approve' ? 'Approved a request' : 'Declined a request', x.title + ' (' + x.user + ')');
      for (const u of [x.uid, ...(x.votes || [])]) notifyUser(userOf(u), r[2] === 'approve' ? 'Request approved' : 'Request declined', r[2] === 'approve' ? `${x.title} will be downloaded.` : `${x.title} was declined.`, 'reqstatus', `title:${x.mediaType}:${x.mediaId}`).catch(() => {});
      mon.reqT = 0;
      return send(res, 200, x);
    }
    if (p === '/api/alerts' && m === 'GET') {
      const a = db.alerts || {}, pub = c => ({ id: c.id, type: c.type, where: c.target ? (() => { try { return new URL(c.target).origin + '/…'; } catch { return '…'; } })() : '', chat: c.type === 'telegram' || c.type === 'pushover' || c.type === 'whatsapp' ? c.chat : '',
        host: c.host || '', port: c.port || '', secure: c.secure || '', user: c.user || '', from: c.from || '', to: c.to || '', hasSecret: !!(c.token || c.pass), name: c.name || '', events: chanEvents(c), tpl: c.tpl || {}, conds: c.conds || [], condMode: c.condMode === 'any' ? 'any' : 'all' });
      return send(res, 200, { quiet: a.quiet || { on: false, from: '23:00', to: '08:00', urgent: QUIET_URGENT }, held: (db.quietHeld || []).length, finished: !!a.finished, offline: !!a.offline, disk: !!a.disk, vpn: !!a.vpn, requests: !!a.requests, reports: a.reports !== false, diskPct: a.diskPct || 90, diskTemp: a.diskTemp || 55, logCount: a.logCount ?? 5, logMins: a.logMins || 15, fillDays: a.fillDays ?? 14, events: ALERT_EVENTS, meta: Object.fromEntries(ALERT_EVENTS.map(k => [k, { ...AL.EVENTS[k], params: AL.paramsOf(k) }])), ops: AL.OPS, channels: (a.channels || []).map(pub) });
    }
    if (p === '/api/alerts' && m === 'PUT') {
      const b = await readBody(req), o = db.alerts || { channels: [] };
      // The old on/off switches only matter to channels saved before each had its own list; keep them unless sent.
      const keep = (k, v) => k in b ? v : o[k];
      db.alerts = { ...o, finished: keep('finished', !!b.finished), offline: keep('offline', !!b.offline), disk: keep('disk', !!b.disk), vpn: keep('vpn', !!b.vpn), requests: keep('requests', !!b.requests), reports: keep('reports', b.reports !== false), diskPct: Math.min(99, Math.max(50, +b.diskPct || o.diskPct || 90)), diskTemp: Math.min(80, Math.max(35, +b.diskTemp || o.diskTemp || 55)),
        logCount: 'logCount' in b ? Math.min(100, Math.max(0, Math.round(+b.logCount) || 0)) : o.logCount, logMins: 'logMins' in b ? Math.min(240, Math.max(5, Math.round(+b.logMins) || 15)) : o.logMins,
        fillDays: 'fillDays' in b ? Math.min(90, Math.max(0, Math.round(+b.fillDays) || 0)) : o.fillDays,
        quiet: b.quiet && typeof b.quiet === 'object' ? quietClean(b.quiet, true) : o.quiet };
      save(); quietFlush().catch(() => {}); audit(me.name, 'Changed alert settings', ''); return send(res, 200, {});
    }
    const chanFields = (b, o = {}) => { const g = k => b[k] != null && String(b[k]).trim() !== '' ? String(b[k]).trim().slice(0, 500) : o[k];
      return { id: o.id || uid(), type: b.type || o.type, target: g('target'), token: g('token'), chat: g('chat'), host: g('host'), port: g('port'), secure: ['ssl', 'starttls', 'none'].includes(b.secure) ? b.secure : o.secure || 'starttls', user: g('user'), pass: g('pass'), from: g('from'), to: g('to'),
        name: b.name != null ? String(b.name).trim().slice(0, 60) : o.name || '', events: Array.isArray(b.events) ? ALERT_EVENTS.filter(k => b.events.includes(k)) : o.events || (o.id ? chanEvents(o) : ALERT_EVENTS.filter(k => !ALERT_QUIET.includes(k))),
        tpl: b.tpl != null ? AL.cleanTpl(b.tpl) : o.tpl || {}, conds: b.conds != null ? AL.cleanConds(b.conds) : o.conds || [], condMode: b.condMode != null ? (b.condMode === 'any' ? 'any' : 'all') : o.condMode || 'all' }; };
    if (p === '/api/alerts/channels' && m === 'POST') {
      const c = chanFields(await readBody(req)), why = channels.problem(c); if (why) return send(res, 400, { error: why });
      db.alerts = db.alerts || {}; (db.alerts.channels = db.alerts.channels || []).push(c); save(); audit(me.name, 'Added an alert channel', c.type); return send(res, 200, { id: c.id });
    }
    if ((r = p.match(/^\/api\/alerts\/channels\/(\w+)$/)) && (m === 'PUT' || m === 'DELETE')) {
      const list = (db.alerts || {}).channels || [], i = list.findIndex(c => c.id === r[1]); if (i < 0) return send(res, 404, { error: 'Not found' });
      if (m === 'DELETE') { list.splice(i, 1); save(); audit(me.name, 'Removed an alert channel', ''); return send(res, 200, {}); }
      const c = chanFields(await readBody(req), list[i]), why = channels.problem(c); if (why) return send(res, 400, { error: why });
      list[i] = c; save(); audit(me.name, 'Edited an alert channel', c.type); return send(res, 200, {});
    }
    // What a message would say, with made-up values for the trigger's parameters.
    const SAMPLE = { user: 'Ravi', title: 'The Long Night', full_title: 'Harbor Lights S02E05 The Long Night', show_name: 'Harbor Lights', episode_name: 'The Long Night', season_num: 2, episode_num: 5, year: 2024,
      media_type: 'episode', player: 'Living room TV', product: 'Plex for Android TV', quality: '1080p', stream_decision: 'direct play', bandwidth: '8.2 Mbps', location: 'lan', progress_percent: 42, duration: '52 min',
      server: 'Plex', library: 'TV Shows', summary: 'A storm cuts the town off for a night.' };
    if (p === '/api/alerts/preview' && m === 'POST') {
      const b = await readBody(req), kind = AL.EVENTS[b.kind] ? b.kind : 'playStart';
      const pr = alertParams(kind, 'Example subject', 'Example message', SAMPLE), r2 = AL.message({ tpl: AL.cleanTpl({ [kind]: { subject: b.subject, body: b.body } }) }, kind, pr);
      return send(res, 200, { subject: r2.subject, body: r2.body, params: AL.paramsOf(kind) });
    }
    if (p === '/api/alerts/test' && m === 'POST') {
      const b = await readBody(req), list = ((db.alerts || {}).channels || []).filter(c => !b.id || c.id === b.id);
      if (b.kind && AL.EVENTS[b.kind]) {
        if (!list.length) return send(res, 400, { error: 'Add a channel first' });
        const pr = alertParams(b.kind, 'GoatMediaStackarr test', 'Alerts are working.', SAMPLE);
        const results = await Promise.all(list.map(async c => { try { const mm = AL.message(c, b.kind, pr); await channels.send(c, mm.subject, mm.body); return { id: c.id, ok: true }; } catch (e) { return { id: c.id, ok: false, error: String(e.message).slice(0, 200) }; } }));
        return send(res, 200, { results });
      }
      if (!list.length) return send(res, 400, { error: 'Add a channel first' });
      const results = await Promise.all(list.map(async c => { try { await channels.send(c, 'GoatMediaStackarr test', 'Alerts are working.'); return { id: c.id, ok: true }; } catch (e) { return { id: c.id, ok: false, error: String(e.message).slice(0, 200) }; } }));
      return send(res, 200, { results });
    }
    const nlPub = nl => { const { archive, ...x } = nl; return { ...x, next: nl.on ? (() => { const d = new Date(nlDue(nl)); if (nl.every === 'day') d.setDate(d.getDate() + 1); else if (nl.every === 'week') d.setDate(d.getDate() + 7); else if (nl.every === 'year') d.setFullYear(d.getFullYear() + 1); else d.setMonth(d.getMonth() + 1); return d.getTime(); })() : 0, sentList: (archive || []).map((a, i) => ({ i, at: a.at, subject: a.subject, sent: a.sent })) }; };
    if (p === '/api/newsletters' && m === 'GET') return send(res, 200, { list: (db.newsletters || []).map(nlPub), channels: ((db.alerts || {}).channels || []).map(c => ({ id: c.id, name: c.name || c.type, type: c.type })),
      libs: db.services.filter(s => ['sonarr', 'radarr'].includes(s.type)).map(s => ({ id: s.id, name: s.name, type: s.type })), mail: !!mailer() });
    if (p === '/api/newsletters' && m === 'POST') {
      const nl = nlClean(await readBody(req)); (db.newsletters = db.newsletters || []).push(nl); save(); audit(me.name, 'Added a newsletter', nl.name); return send(res, 200, nlPub(nl));
    }
    if ((r = p.match(/^\/api\/newsletters\/(\w+)(?:\/(preview|send|archive)(?:\/(\d+))?)?$/))) {
      const list = db.newsletters || [], i = list.findIndex(x => x.id === r[1]); if (i < 0) return send(res, 404, { error: 'Not found' });
      const nl = list[i];
      if (!r[2] && m === 'PUT') { list[i] = nlClean(await readBody(req), nl); save(); audit(me.name, 'Changed a newsletter', list[i].name); return send(res, 200, nlPub(list[i])); }
      if (!r[2] && m === 'DELETE') { list.splice(i, 1); save(); audit(me.name, 'Removed a newsletter', nl.name); return send(res, 200, {}); }
      if (r[2] === 'preview' && m === 'GET' && nl.every === 'year') { const now = new Date(), y = now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1, v = await wrapped(y, null); return send(res, 200, { subject: wrapSubject(nl, y), html: wrappedHtml(v, baseUrl(), { intro: nl.intro, foot: nlOpts(nl).foot }), count: v.watch ? v.watch.plays : 0 }); }
      if (r[2] === 'preview' && m === 'GET') { const n = await newsData({ days: nl.days, sids: nl.sids, kinds: nl.kinds, max: nl.max }); return send(res, 200, { subject: nlSubject(nl, n), html: newsHtml(n, baseUrl(), nlOpts(nl)), count: n.added.length }); }
      if (r[2] === 'send' && m === 'POST') { if (!nl.to.channels.length && !nl.to.everyone) return send(res, 400, { error: 'Pick who gets it first' }); const out = await nlSend(nl); audit(me.name, 'Sent a newsletter', nl.name); return send(res, 200, out); }
      if (r[2] === 'archive' && m === 'GET' && r[3] != null) { const a = (nl.archive || [])[+r[3]]; if (!a) return send(res, 404, { error: 'Not found' }); return send(res, 200, { subject: a.subject, at: a.at, html: a.html }); }
      return send(res, 405, { error: 'Not allowed' });
    }
    const SCOPES = ['apps', 'traffic', 'downloads', 'upcoming', 'watching'], LOOKS = ['auto', 'dark', 'light'];
    const linkScopes = b => Object.fromEntries(SCOPES.map(k => [k, k === 'apps' ? b[k] !== false : !!b[k]]));
    // Switch profile, festival rows and new-season alerts.
    if (p === '/api/watchsettings' && m === 'GET') return send(res, 200, { ...wsCfg(), newSeason: nsCfg(), festival: (f => f ? { name: f.name, line: FEST.line(f) } : null)(FEST.current()) });
    if (p === '/api/watchsettings' && m === 'PUT') {
      const b = await readBody(req), c = wsCfg();
      for (const k of ['switcher', 'kidsNoPin', 'festivals']) if (typeof b[k] === 'boolean') c[k] = b[k];
      db.settings.watch = c;
      if (b.newSeason) db.settings.newSeason = { on: !!b.newSeason.on, auto: !!b.newSeason.auto };
      save(); audit(me.name, 'Changed watching settings', JSON.stringify(b).slice(0, 200)); return send(res, 200, { ...wsCfg(), newSeason: nsCfg() });
    }
    if (p === '/api/newseason/check' && m === 'POST') return send(res, 200, { found: await seasonTick(true) });
    if (p === '/api/listsettings' && m === 'GET') {
      const k = listKeys(), hint = v => v ? '\u2022\u2022\u2022\u2022' + v.slice(-4) : '';
      return send(res, 200, { traktSecret: !!traktApp().secret, trakt: { on: !!k.trakt, hint: hint(k.trakt) }, tmdb: { on: !!k.tmdb, hint: hint(k.tmdb) }, tvdb: { on: !!k.tvdb, hint: hint(k.tvdb) }, omdb: { on: !!omdbKey(), hint: hint(omdbKey()) }, anilist: aniApp() });
    }
    if (p === '/api/listsettings' && m === 'PUT') {
      const b = await readBody(req), cur = (db.settings.lists = db.settings.lists || {}), field = { trakt: 'id', tmdb: 'key', tvdb: 'key' }, changed = [];
      for (const src of Object.keys(field)) {
        if (typeof b[src] !== 'string') continue;   // left out: keep what is saved
        const v = b[src].trim();
        if (v && !/^[\w.\-]{8,2000}$/.test(v)) return send(res, 400, { error: `That does not look like a ${listsLib.NAMES[src]} key. Copy it again without spaces.` });
        if (v) cur[src] = { ...(src === 'trakt' && cur.trakt && cur.trakt.secret ? { secret: cur.trakt.secret } : {}), [field[src]]: v }; else delete cur[src];
        changed.push(listsLib.NAMES[src] + (v ? ' saved' : ' removed'));
      }
      // The Trakt app's secret: needed only for people to connect their own Trakt (watchlist and history sync).
      if (typeof b.traktSecret === 'string') { const v = b.traktSecret.trim(); if (v && !/^[\w.\-]{8,2000}$/.test(v)) return send(res, 400, { error: 'That does not look like a Trakt client secret.' });
        if (v) { if (!cur.trakt) return send(res, 400, { error: 'Add the Trakt client ID too.' }); cur.trakt.secret = v; } else if (cur.trakt) delete cur.trakt.secret; changed.push('Trakt secret ' + (v ? 'saved' : 'removed')); }
      // OMDb (IMDb and Rotten Tomatoes scores) and the AniList app (its client number, for people to connect AniList).
      if (typeof b.omdb === 'string') { const v = b.omdb.trim(); if (v && !/^[\w]{6,40}$/.test(v)) return send(res, 400, { error: 'That does not look like an OMDb key (8 letters and numbers).' });
        if (v) cur.omdb = { key: v }; else delete cur.omdb; swrDrop('scores:'); changed.push('OMDb ' + (v ? 'saved' : 'removed')); }
      if (b.anilist !== undefined) { const v = String(b.anilist || '').trim(); if (v && !/^\d{1,10}$/.test(v)) return send(res, 400, { error: 'The AniList client ID is a number (AniList, Settings, Developer).' });
        if (v) cur.anilist = { id: v }; else delete cur.anilist; changed.push('AniList ' + (v ? 'saved' : 'removed')); }
      save(); audit(me.name, 'Changed Discover list keys', changed.join(', ')); return send(res, 200, lists.enabled());
    }
    if (p === '/api/plexsettings' && m === 'GET') {
      const c = plexCfg();
      return send(res, 200, { on: c.on || !!(db.settings.plexLogin || {}).on, only: !!(db.settings.plexLogin || {}).only, auto: c.auto, sid: c.sid, servers: db.services.filter(x => x.type === 'plex').map(x => ({ id: x.id, name: x.name })), access: c.access, perms: c.perms, hide: c.hide, linked: db.users.filter(x => x.plex).length });
    }
    if (p === '/api/plexsettings' && m === 'PUT') {
      const b = await readBody(req), o = db.settings.plexLogin || {}, srv = db.services.find(x => x.id === b.sid && x.type === 'plex');
      if (b.on && !srv && !db.services.some(x => x.type === 'plex')) return send(res, 400, { error: 'Add your Plex server under Settings, then Apps, first.' });
      db.settings.plexLogin = { on: !!b.on, only: !!b.on && !!b.only, sid: srv ? srv.id : (o.sid || ''), auto: b.auto !== false,
        access: Array.isArray(b.access) ? b.access.filter(a => db.services.some(x => x.id === a)) : o.access,
        perms: b.perms ? Object.fromEntries(['add', 'control', 'remove', 'request'].map(k => [k, b.perms[k] === true])) : o.perms, hide: 'hide' in b ? cleanHide(b.hide) : o.hide };
      // Plex only from now on: profiles that signed in another way are signed out (admins and Plex sign-ins stay).
      if (db.settings.plexLogin.only && !o.only) { let n = 0; for (const [k, v] of sessions) { const u2 = db.users.find(x => x.id === v.uid); if (u2 && u2.role !== 'admin' && v.via !== 'plex') { sessions.delete(k); n++; } } if (n) saveSess(); }
      save(); audit(me.name, 'Changed Sign in with Plex', b.on ? (db.settings.plexLogin.only ? 'on, Plex only' : 'on') : 'off'); return send(res, 200, {});
    }
    if (p === '/api/signin' && m === 'GET') {
      const mc = mailer();
      return send(res, 200, { mail: !!mc, mailFrom: mc ? mc.from : '', publicUrl: baseUrl(), urlFromEnv: !!process.env.PUBLIC_URL, loginArt: wpMode(), cached: wpList().filter(f => LIBWP.test(f)).length, own: wpList().filter(f => !LIBWP.test(f)).length, wp: { at: wpState.at, running: wpBusy, errors: wpState.errors } });
    }
    if (p === '/api/signin/refresh' && m === 'POST') { const r0 = await wpSync(true); return send(res, 200, { ok: r0.ok, count: r0.count, saved: r0.saved, errors: r0.errors }); }
    if (p === '/api/signin' && m === 'PUT') {
      const b = await readBody(req);
      if (b.loginArt != null) { db.settings.loginArt = b.loginArt === 'scenes' ? 'scenes' : 'library'; if (wpMode() === 'library') wpKick(); }
      if (b.publicUrl != null && !process.env.PUBLIC_URL) {
        const v = cut(b.publicUrl, 200).trim().replace(/\/+$/, '');
        if (v && !/^https?:\/\/[^\s/]+$/i.test(v)) return send(res, 400, { error: 'Enter the address like https://media.example.com or http://192.168.1.10:5080' });
        db.settings.publicUrl = v; setTimeout(goatLinks, 0);
      }
      save(); audit(me.name, 'Changed sign-in options', ''); return send(res, 200, {});
    }
    if (p === '/api/signin/test' && m === 'POST') {
      const mc = mailer(); if (!mc) return send(res, 400, { error: 'Add an email alert channel first (Settings, then Alerts)' });
      if (!me.email) return send(res, 400, { error: 'Save your own email address first (Settings, then Account)' });
      await sendRecovery(mc, me.email, 'GoatMediaStackarr test email', 'Password recovery emails will arrive like this one.'); return send(res, 200, {});
    }
    if (p === '/api/statuslinks' && m === 'GET') return send(res, 200, db.statusLinks.map(x => ({ id: x.id, name: x.name, scopes: x.scopes, note: x.note || '', look: x.look || 'auto', at: x.at, used: x.used || 0, lastUsed: x.lastUsed || 0 })));
    if (p === '/api/statuslinks/preview' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, sc = Object.fromEntries(SCOPES.map(k => [k, q.get(k) === '1']));
      return send(res, 200, await statusData({ name: cut(q.get('name'), 60).trim() || 'Status page', note: cut(q.get('note'), 160).trim(), look: LOOKS.includes(q.get('look')) ? q.get('look') : 'auto', scopes: sc }));
    }
    const invOut = x => ({ id: x.id, label: x.label || '', at: x.at, by: x.by || '', exp: x.exp || 0, max: x.max || 0, used: x.used || 0, people: x.people || [], access: x.access || [],
      perms: x.perms || null, kids: x.kids || null, reqLimit: x.reqLimit || null, autoApprove: !!x.autoApprove, hint: x.hint || '', plex: x.plex || null, jellyfin: !!x.jellyfin, welcome: x.welcome || '', viaPlex: inviteViaPlex(x), guestDays: x.guestDays || 0,
      live: (!x.exp || x.exp > Date.now()) && (!x.max || (x.used || 0) < x.max) });
    if (p === '/api/settings/2fa' && m === 'GET') return send(res, 200, { policy: tfaPolicy(), missing: db.users.filter(need2fa).map(u => u.name) });
    if (p === '/api/settings/2fa' && m === 'PUT') {
      const v = (await readBody(req)).policy; if (!['none', 'admins', 'everyone'].includes(v)) return send(res, 400, { error: 'Bad request' });
      db.settings.require2fa = v; save(); audit(me.name, 'Changed who must use two-step sign-in', v);
      return send(res, 200, { policy: v, missing: db.users.filter(need2fa).map(u => u.name) });
    }
    if (p === '/api/invites' && m === 'GET') return send(res, 200, db.invites.map(invOut).reverse());
    // The Plex libraries an invite can share (the owner's server).
    if (p === '/api/invites/plexlibs' && m === 'GET') {
      const s = db.services.find(x => x.type === 'plex' && x.apiKey); if (!s) return send(res, 200, []);
      const d = await plexGet(s, '/library/sections').catch(() => null);
      return send(res, 200, (((d || {}).MediaContainer || {}).Directory || []).map(x => ({ key: String(x.key), title: cut(x.title, 60), type: x.type || '' })));
    }
    if (p === '/api/invites' && m === 'POST') {
      const b = await readBody(req); if (db.invites.length >= 100) return send(res, 400, { error: 'That is a lot of invites. Remove some old ones first.' });
      const code = crypto.randomBytes(18).toString('base64url'), days = Math.round(+b.days || 0), max = Math.round(+b.max || 0);
      const n = Math.round(+(b.reqLimit || {}).n), d = Math.round(+(b.reqLimit || {}).days);
      const x = { id: uid(), hash: th(code), hint: code.slice(0, 4), label: cut(b.label, 60).trim(), at: Date.now(), by: me.name,
        exp: days > 0 ? Date.now() + Math.min(days, 365) * 864e5 : 0, max: max > 0 ? Math.min(max, 1000) : 0, used: 0,
        access: (Array.isArray(b.access) ? b.access : []).filter(a => db.services.some(s2 => s2.id === a)),
        perms: b.perms ? Object.fromEntries(['add', 'control', 'remove', 'request'].map(k => [k, b.perms[k] !== false])) : null,
        kids: b.kids ? { age: Math.min(17, Math.max(0, Math.round(+b.kids.age) || 7)) } : null,
        reqLimit: n > 0 ? { n: Math.min(n, 1000), days: Math.min(Math.max(d || 7, 1), 365) } : null, autoApprove: !!b.autoApprove,
        plex: b.plex && b.plex.on ? { on: true, libs: (Array.isArray(b.plex.libs) ? b.plex.libs : []).map(String).filter(k => /^\d+$/.test(k)).slice(0, 50) } : null,
        jellyfin: !!b.jellyfin, welcome: cut(String(b.welcome || '').trim(), 800), viaPlex: !!b.viaPlex || plexOnly(),
        guestDays: Math.min(90, Math.max(0, Math.round(+b.guestDays || 0))) };
      if (x.viaPlex && !db.services.some(s2 => s2.type === 'plex')) return send(res, 400, { error: 'Add your Plex server under Settings, then Apps, first.' });
      db.invites.push(x); save(); audit(me.name, 'Made an invite link', x.label || x.id);
      return send(res, 200, { ...invOut(x), code });
    }
    if ((r = p.match(/^\/api\/invites\/(\w+)$/)) && m === 'DELETE') {
      const x = db.invites.find(l => l.id === r[1]); if (!x) return send(res, 404, { error: 'Not found' });
      db.invites = db.invites.filter(l => l !== x); save(); audit(me.name, 'Removed an invite link', x.label || x.id); return send(res, 200, {});
    }
    if (p === '/api/statuslinks' && m === 'POST') {
      const b = await readBody(req), token = crypto.randomBytes(24).toString('base64url');
      const x = { id: uid(), name: cut(b.name, 60).trim() || 'Status page', note: cut(b.note, 160).trim(), look: LOOKS.includes(b.look) ? b.look : 'auto', hash: th(token), at: Date.now(), used: 0, scopes: linkScopes(b) };
      db.statusLinks.push(x); save(); audit(me.name, 'Created a status link', x.name); return send(res, 200, { id: x.id, token });
    }
    if ((r = p.match(/^\/api\/statuslinks\/(\w+)$/)) && m === 'PUT') {
      const x = db.statusLinks.find(l => l.id === r[1]); if (!x) return send(res, 404, { error: 'Not found' });
      const b = await readBody(req);
      if (b.name != null) x.name = cut(b.name, 60).trim() || x.name;
      if (b.note != null) x.note = cut(b.note, 160).trim();
      if (LOOKS.includes(b.look)) x.look = b.look;
      if (b.scopes && typeof b.scopes === 'object') x.scopes = linkScopes(b.scopes);
      delete pubCache[x.hash]; save(); audit(me.name, 'Changed a status link', x.name);
      return send(res, 200, { id: x.id, name: x.name, scopes: x.scopes, note: x.note || '', look: x.look || 'auto' });
    }
    if ((r = p.match(/^\/api\/statuslinks\/(\w+)\/regenerate$/)) && m === 'POST') {
      const x = db.statusLinks.find(l => l.id === r[1]); if (!x) return send(res, 404, { error: 'Not found' });
      const token = crypto.randomBytes(24).toString('base64url'); delete pubCache[x.hash]; x.hash = th(token); x.used = 0; x.lastUsed = 0;
      save(); audit(me.name, 'Made a new address for a status link', x.name); return send(res, 200, { id: x.id, token });
    }
    if ((r = p.match(/^\/api\/statuslinks\/(\w+)$/)) && m === 'DELETE') {
      const x = db.statusLinks.find(l => l.id === r[1]); if (!x) return send(res, 404, { error: 'Not found' });
      db.statusLinks = db.statusLinks.filter(l => l !== x); delete pubCache[x.hash]; save(); audit(me.name, 'Removed a status link', x.name); return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/users\/(\w+)\/2fa\/reset$/)) && m === 'POST') {
      const u = userOf(r[1]); if (!u) return send(res, 404, { error: 'Not found' });
      u.totp = undefined; save(); audit(me.name, 'Turned off two-step sign-in for', u.name); return send(res, 200, {});
    }
    if (p === '/api/watchlist/settings' && m === 'PUT') {
      const b = await readBody(req); db.settings.watchlist = { ...(db.settings.watchlist || {}), auto: !!b.auto }; save();
      audit(me.name, 'Changed watchlists', db.settings.watchlist.auto ? 'request automatically' : 'do not request'); return send(res, 200, { auto: db.settings.watchlist.auto });
    }
    // Copying backups to Google Drive, OneDrive or iCloud Drive (lib/cloud.js; rclone does the work).
    const cloudPub = () => { const o = db.settings.cloud || {}, c = CLOUD.clean({}, o); return { ...c, types: CLOUD.TYPES, old: ['s3', 'webdav'].includes(o.type) ? o.type : '', oneTap: CLOUD.googleOn(), busy: !!cloudBusy, ...(c.connected ? {} : { pending: CLOUD.authPending() }) }; };
    if (p === '/api/cloud' && m === 'GET') return send(res, 200, cloudPub());
    if (p === '/api/cloud' && m === 'PUT') {
      const b = await readBody(req), c = CLOUD.clean({ ...b, type: (db.settings.cloud || {}).type }, db.settings.cloud || {}), bad = CLOUD.problem(c);
      if (bad && (c.on || b.on)) return send(res, 400, { error: bad });
      db.settings.cloud = c; save(); audit(me.name, 'Changed cloud backup', c.on ? CLOUD.TYPES[c.type] : 'off'); return send(res, 200, cloudPub());
    }
    if (p === '/api/cloud/test' && m === 'POST') {
      const c = CLOUD.clean({}, db.settings.cloud || {}), bad = CLOUD.problem(c); if (bad) return send(res, 400, { error: bad });
      try { await CLOUD.test(c); return send(res, 200, { ok: true }); } catch (e) { return send(res, 400, { error: cut(e.message, 300) }); }
    }
    // Connecting: Google Drive and OneDrive through their own sign-in page; iCloud with the Apple ID and a code.
    if (p === '/api/cloud/connect' && m === 'POST') {
      if (DEMO) return send(res, 403, { error: 'This is turned off in the demo' });
      const b = await readBody(req), type = String(b.type || '');
      try {
        if (b.step === 'start' && type === 'drive' && b.back && CLOUD.googleOn()) return send(res, 200, { ...CLOUD.googleStart(b.back), oneTap: true });
        if (b.step === 'start' && ['drive', 'onedrive'].includes(type)) return send(res, 200, await CLOUD.authStart(type));
        const done = acct => { db.settings.cloud = { ...CLOUD.clean({ type }, {}), on: true, connected: true, account: cut(acct || CLOUD.TYPES[type], 120), folder: (db.settings.cloud || {}).folder || 'GoatMediaStackarr', keep: (db.settings.cloud || {}).keep || 7 };
          save(); audit(me.name, 'Connected cloud backup', CLOUD.TYPES[type]); return send(res, 200, cloudPub()); };
        if (b.step === 'finish' && ['drive', 'onedrive'].includes(type)) { const r2 = await CLOUD.authFinish(b.url, type); return done(r2.account); }
        if (b.step === 'start' && type === 'iclouddrive') { const r2 = await CLOUD.icloudStart(b.appleId, b.password); if (r2.need) return send(res, 200, r2); return done(r2.account); }
        if (b.step === 'code' && type === 'iclouddrive') { const r2 = await CLOUD.icloudCode(b.state, b.code); if (r2.need) return send(res, 200, { ...r2, error: 'Apple asked for another code' }); return done(cut(b.appleId, 120)); }
        return send(res, 400, { error: 'Bad request' });
      } catch (e) { return send(res, 400, { error: cut(e.message, 300) }); }
    }
    if (p === '/api/cloud/disconnect' && m === 'POST') {
      CLOUD.stopAuth(); CLOUD.forget(); db.settings.cloud = { ...CLOUD.clean({}, {}), folder: (db.settings.cloud || {}).folder, keep: (db.settings.cloud || {}).keep }; save();
      audit(me.name, 'Disconnected cloud backup', ''); return send(res, 200, cloudPub());
    }
    // Runs in the background: the whole stack's backup can take many minutes to upload, longer than a browser or a
    // proxy in front (Cloudflare gives up after 100 seconds) waits. The page watches "busy", then shows "last".
    if (p === '/api/cloud/now' && m === 'POST') {
      const c = CLOUD.clean({}, db.settings.cloud || {}); if (!c.on) return send(res, 400, { error: 'Turn cloud backup on first' });
      if (!cloudBusy) cloudBusy = (async () => {
        const name = backupNow('auto', false); await cloudCopy(path.join(BK, name), name);
        // The newest backup of the whole stack goes along too.
        const st = goatSB ? (goatSB.list() || []).sort((a, b) => String(b.name).localeCompare(String(a.name)))[0] : null;
        if (st) await cloudCopy(path.join(goatSB.DIR(), st.name), st.name);
      })().catch(() => {}).finally(() => { cloudBusy = null; });
      return send(res, 202, cloudPub());
    }
    if (p === '/api/bots' && m === 'GET') { const c = db.settings.bots || {}, st = bots.state();
      return send(res, 200, { telegram: { set: !!(c.telegram || {}).token, name: (c.telegram || {}).name || '', ...st.telegram }, discord: { set: !!(c.discord || {}).token, name: (c.discord || {}).name || '', ...st.discord }, linked: db.users.filter(u => u.chats && Object.keys(u.chats).length).map(u => ({ name: u.name, chats: Object.keys(u.chats) })) }); }
    // The Discord server: the bot makes its channels (welcome, new arrivals, server status, requests, problem reports),
    // members' channels only for the member role(s) Membarr gives; and what it posts there.
    // Plex access by profile.
    if (p === '/api/plexaccess' && m === 'GET') {
      const c = paCfg(), st = paState();
      let roles = [], libs = st.libs || [];
      if (!libs.length) try { libs = (await paLibraries(await plexTvBase())).dirs; } catch {}
      return send(res, 200, { on: c.on, profiles: c.profiles, def: c.def, manual: c.manual, skip: c.skip, levels: PA.LEVELS, libs, people: st.people || [], at: st.at || 0, log: (st.log || []).slice(0, 30), dcError: st.dcError || '',
        discord: !!((db.settings.discordServer || {}).guild && (db.settings.bots || {}).discord), roles, starter: !db.settings.plexAccess });
    }
    if (p === '/api/plexaccess' && m === 'PUT') {
      const b = await readBody(req), cur = db.settings.plexAccess || {};
      const next = { on: 'on' in b ? !!b.on : !!cur.on, profiles: Array.isArray(b.profiles) ? b.profiles.slice(0, 20) : (cur.profiles || PA.STARTER), def: b.def && typeof b.def === 'object' ? b.def : (cur.def || PA.DEFAULT),
        manual: b.manual && typeof b.manual === 'object' ? Object.fromEntries(Object.entries(b.manual).filter(([k, v]) => /^\d{1,15}$/.test(k) && typeof v === 'string' && v).slice(0, 500)) : (cur.manual || {}), skip: Array.isArray(b.skip) ? b.skip.filter(x => /^\d{1,15}$/.test(String(x))).slice(0, 200) : (cur.skip || []) };
      const c = PA.cfgOf(next);
      const roleNames = c.profiles.map(x => x.role.toLowerCase()).filter(Boolean); if (new Set(roleNames).size !== roleNames.length) return send(res, 400, { error: 'Two profiles have the same Discord role' });
      db.settings.plexAccess = { on: c.on, profiles: c.profiles, def: c.def, manual: c.manual, skip: c.skip }; save();
      audit(me.name, 'Changed Plex access profiles', `${c.on ? 'on' : 'off'}, ${c.profiles.length} profiles, default up to ${c.def.maxAge}`);
      // Membarr invites with the Default profile's libraries.
      try { const f = path.join(GOAT_CONFIG, 'membarr', 'config.ini'); if (fs.existsSync(f)) { const M = require('./lib/membarr'), old = fs.readFileSync(f, 'utf8'), libsOf = t => (M.parse(t).bot_envs || {}).plex_libs || '', nu = M.setLibs(old, paMembarrLibs());
        if (libsOf(nu) !== libsOf(old)) { fs.writeFileSync(f, nu, { mode: 0o600 }); goatControl({ cmd: 'restart', engine: 'membarr' }).catch(() => {}); } } } catch {}
      return send(res, 200, { ok: true });
    }
    if (p === '/api/plexaccess/run' && m === 'POST') {
      const b = await readBody(req);
      try { return send(res, 200, await plexAccessRun({ dry: !!b.dry })); } catch (e) { return send(res, 502, { error: e.message }); }
    }
    if (p === '/api/plexaccess/roles' && m === 'POST') {
      const gid = (db.settings.discordServer || {}).guild; if (!gid) return send(res, 400, { error: 'Set up your Discord server first (Settings → Alerts)' });
      try { const made = await bots.makeRoles(gid, paCfg().profiles.filter(x => x.role).map(x => ({ name: x.role, color: x.color }))); audit(me.name, 'Made Discord roles', made.join(', ') || 'none needed'); return send(res, 200, { made }); }
      catch (e) { return send(res, 502, { error: /Missing Permissions/i.test(e.message) ? 'The bot may not make roles: add the bot again with the link under it (it asks for Manage Roles), then try again.' : 'Discord said: ' + cut(e.message, 200) }); }
    }
    if (p === '/api/bots/discord/server' && m === 'GET') {
      const c = dcServer(); let guilds = [], error = '';
      if ((db.settings.bots || {}).discord) try { guilds = await bots.guilds(); } catch (e) { error = e.message; }
      let roles = []; try { roles = require('./lib/membarr').state(fs.readFileSync(path.join(GOAT_CONFIG, 'membarr', 'config.ini'), 'utf8')).roles; } catch {}
      return send(res, 200, { digest: c.digest !== false, digestDay: c.digestDay == null ? 0 : +c.digestDay, digestHour: c.digestHour == null ? 18 : +c.digestHour, welcomeDm: c.welcomeDm !== false, welcomeText: c.welcomeText || '', welcomeDefault: dcGuideDefault(), welcomeError: c.welcomeError || '',
        guild: c.guild || '', channels: c.channels || {}, news: c.news !== false, status: c.status !== false, roles: (c.roles && c.roles.length ? c.roles : roles), membarrRoles: roles, guilds, error, at: c.at || 0, made: c.made || [], missingRoles: c.missingRoles || [] });
    }
    if (p === '/api/bots/discord/server' && m === 'PUT') {
      const b = await readBody(req), c = { ...dcServer() };
      if ('news' in b) c.news = !!b.news; if ('status' in b) c.status = !!b.status;
      if ('digest' in b) c.digest = !!b.digest; if ('welcomeDm' in b) c.welcomeDm = !!b.welcomeDm;
      if ('digestDay' in b && +b.digestDay >= 0 && +b.digestDay <= 6) c.digestDay = Math.floor(+b.digestDay);
      if ('digestHour' in b && +b.digestHour >= 0 && +b.digestHour <= 23) c.digestHour = Math.floor(+b.digestHour);
      if ('welcomeText' in b) { const t = String(b.welcomeText || '').trim().slice(0, 1990); if (t && t !== dcGuideDefault()) c.welcomeText = t; else delete c.welcomeText; }
      db.settings.discordServer = c; save(); audit(me.name, 'Changed the Discord server posts', `new arrivals ${c.news !== false ? 'on' : 'off'}, status ${c.status !== false ? 'on' : 'off'}`);
      return send(res, 200, {});
    }
    if (p === '/api/bots/discord/setup' && m === 'POST') {
      const b = await readBody(req), gid = String(b.guild || '').trim();
      if (!(db.settings.bots || {}).discord) return send(res, 400, { error: 'Add the Discord bot first' });
      if (!/^\d{15,22}$/.test(gid)) return send(res, 400, { error: 'Pick your Discord server' });
      const roles = [...new Set(String(b.roles || '').split(',').map(r => r.trim()).filter(Boolean))].slice(0, 10);
      const c = dcServer(), again = c.guild === gid;
      let r; try { r = await bots.setupServer(gid, again ? c.channels : null, roles, b.welcome === false || (again && c.channels && c.channels.welcome) ? '' : dcWelcome()); }
      catch (e) { return send(res, 502, { error: /Missing Permissions|Missing Access/i.test(e.message) ? 'The bot may not make channels in that server yet. Press "Add the bot again" to give it the permissions it needs, then try again.' : 'Discord said: ' + cut(e.message, 200) }); }
      db.settings.discordServer = { ...c, guild: gid, channels: r.channels, roles, made: r.made, missingRoles: r.missingRoles, at: Date.now() }; save();
      audit(me.name, 'Set up the Discord server', r.made.length ? 'made ' + r.made.join(', ') : 'channels checked');
      return send(res, 200, db.settings.discordServer);
    }
    if (p === '/api/bots/discord/digest' && m === 'POST') {
      if (!dcOn('news')) return send(res, 400, { error: 'Set up the server first' });
      try { await dcDigest(); } catch (e) { return send(res, 502, { error: 'Discord said: ' + cut(e.message, 200) }); }
      audit(me.name, 'Sent the Discord weekly digest', 'by hand'); return send(res, 200, {});
    }
    if (p === '/api/bots/discord/test' && m === 'POST') {
      if (!dcOn('news') && !dcOn('status')) return send(res, 400, { error: 'Set up the server first' });
      await dcPost(dcOn('status') ? 'status' : 'news', '👋 Test from GoatMediaStackarr. ' + serverStatusText());
      return send(res, 200, {});
    }
    if (p === '/api/bots' && m === 'PUT') {
      const b = await readBody(req), c = db.settings.bots || {};
      for (const k of ['telegram', 'discord']) {
        if (!(k in b)) continue; const t = String(b[k] || '').trim();
        if (!t) { delete c[k]; continue; }
        if (!(k === 'telegram' ? /^\d{5,15}:[\w-]{30,60}$/ : /^[\w-]{20,40}\.[\w-]{4,10}\.[\w-]{20,60}$/).test(t)) return send(res, 400, { error: `That does not look like a ${k === 'telegram' ? 'Telegram bot token (from @BotFather)' : 'Discord bot token (Developer Portal → Bot → Reset Token)'}` });
        if (k === 'discord') { let mt = ''; try { mt = fs.readFileSync(path.join(GOAT_CONFIG, 'membarr', 'token'), 'utf8').trim(); } catch {}
          if (mt && mt === t) return send(res, 400, { error: 'That is the Membarr bot\'s token. This needs a second bot of its own (New Application in the Developer Portal): two programs cannot share one bot.' }); }
        let name; try { name = await bots.check(k, t); } catch (e) { return send(res, 400, { error: `${k === 'telegram' ? 'Telegram' : 'Discord'} did not accept that token: ${cut(e.message, 160)}` }); }
        c[k] = { token: t, name: cut(name, 60) };
      }
      db.settings.bots = c; save(); bots.sync(); audit(me.name, 'Changed the chat bots', Object.keys(c).join(', ') || 'none');
      return send(res, 200, {});
    }
    // Preferred audio language (lib/langpref.js): the original language always, and dual or multi audio for the
    // languages you add. Set up in every Radarr and Sonarr.
    if (p === '/api/langpref' && m === 'GET') return send(res, 200, { ...LP.clean({}, db.settings.audioPref || {}), all: LP.LANGS, apps: db.services.filter(x => ['sonarr', 'radarr'].includes(x.type)).map(x => x.name), results: (db.settings.audioPref || {}).results || [] });
    if (p === '/api/langpref' && m === 'PUT') {
      const c = LP.clean(await readBody(req), db.settings.audioPref || {});
      db.settings.audioPref = c; save();
      const results = await audioPrefApply();
      audit(me.name, 'Set the sound language', !c.on ? 'off' : 'original' + (c.extra.length ? ' + ' + c.extra.join(' + ') : '') + (c.wait ? ', waits for every language' : ''));
      return send(res, 200, { ...LP.clean({}, db.settings.audioPref), results });
    }
    if (p === '/api/heal' && m === 'GET') return send(res, 200, { cfg: healCfg(), log: db.healLog || [] });
    if (p === '/api/heal' && m === 'PUT') {
      const b = await readBody(req);
      db.settings.heal = { on: !!b.on, stuck: !!b.stuck, failed: !!b.failed, apps: !!b.apps, hours: Math.min(168, Math.max(2, Math.round(+b.hours) || 24)) };
      save(); audit(me.name, 'Changed self-healing', db.settings.heal.on ? 'on' : 'off'); return send(res, 200, { cfg: healCfg() });
    }
    // ---------- Backups of the whole stack (every app inside the container) ----------
    if (p.startsWith('/api/stack/backups')) {
      if (!GOAT_MANAGED || !goatSB) return send(res, 404, { error: 'Only inside GoatMediaStackarr' });
      const sb = db.settings.stackBackup || {}, cfg = { on: !!sb.on, hour: sb.hour ?? 4, keep: sb.keep || 7, weekly: !!sb.weekly, day: sb.day ?? 0, last: sb.last || 0, lastResult: sb.lastResult || null };
      if (p === '/api/stack/backups' && m === 'GET') {
        let free = 0; try { const st = fs.statfsSync(goatSB.DIR()); free = st.bavail * st.bsize; } catch {}
        return send(res, 200, { cfg, dir: goatSB.DIR(), free, parts: Object.fromEntries(Object.entries(goatSB.PARTS).map(([k, v]) => [k, v.name])), files: goatSB.list(), job: sbJob() });
      }
      if (p === '/api/stack/backups/config' && m === 'PUT') {
        const b = await readBody(req);
        db.settings.stackBackup = { ...sb, on: !!b.on, hour: Math.min(23, Math.max(0, Math.round(+b.hour) || 0)), keep: Math.min(60, Math.max(1, Math.round(+b.keep) || 7)), weekly: !!b.weekly, day: Math.min(6, Math.max(0, Math.round(+b.day) || 0)) };
        save(); audit(me.name, 'Changed backups of the stack', db.settings.stackBackup.on ? 'on' : 'off'); return send(res, 200, {});
      }
      if (p === '/api/stack/backups/run' && m === 'POST') {
        const b = await readBody(req), r = await goatControl({ cmd: 'stack-backup', only: Array.isArray(b.only) ? b.only.map(String) : [], keep: (db.settings.stackBackup || {}).keep || 7 });
        audit(me.name, 'Started a backup of the stack', ''); return send(res, r.ok ? 200 : 400, r.ok ? { job: sbJob() } : { error: r.error });
      }
      if (p === '/api/stack/backups/restore' && m === 'POST') {
        const b = await readBody(req), name = String(b.name || '');
        if (!goatSB.NAME_RE.test(name)) return send(res, 400, { error: 'Not a backup' });
        const r = await goatControl({ cmd: 'stack-restore', name, only: Array.isArray(b.only) ? b.only.map(String) : [] });
        audit(me.name, 'Started putting back a backup of the stack', name + (Array.isArray(b.only) && b.only.length ? ': ' + b.only.join(', ') : '')); return send(res, r.ok ? 200 : 400, r.ok ? { job: sbJob() } : { error: r.error });
      }
      if ((r = p.match(/^\/api\/stack\/backups\/([\w.-]+)$/))) {
        if (!goatSB.NAME_RE.test(r[1]) || !goatSB.list().some(x => x.name === r[1])) return send(res, 404, { error: 'That backup is not there' });
        if (m === 'DELETE') { const x = await goatControl({ cmd: 'stack-remove', name: r[1] }); audit(me.name, 'Deleted a backup of the stack', r[1]); return send(res, x.ok ? 200 : 400, x.ok ? {} : { error: x.error }); }
        if (m === 'GET') {
          const f = path.join(goatSB.DIR(), r[1]), st = fs.statSync(f);
          audit(me.name, 'Downloaded a backup of the stack', r[1]);
          res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Length': st.size, 'Content-Disposition': `attachment; filename="${r[1]}"`, 'Cache-Control': 'no-store' });
          return fs.createReadStream(f).pipe(res);
        }
      }
      return send(res, 404, { error: 'Not found' });
    }
    if (p === '/api/backups' && m === 'GET') {
      const files = fs.existsSync(BK) ? fs.readdirSync(BK).filter(f => BKRE.test(f)).sort().reverse().map(f => { const st = fs.statSync(path.join(BK, f)); return { name: f, size: st.size, at: st.mtimeMs }; }) : [];
      return send(res, 200, { cfg: { on: !!db.settings.backup?.on, keep: db.settings.backup?.keep || 7, hour: db.settings.backup?.hour ?? 3 }, files });
    }
    if (p === '/api/backups/config' && m === 'PUT') {
      const b = await readBody(req); db.settings.backup = { ...(db.settings.backup || {}), on: !!b.on, keep: Math.min(60, Math.max(1, Math.round(+b.keep) || 7)), hour: Math.min(23, Math.max(0, Math.round(+b.hour) || 0)) };
      save(); audit(me.name, 'Changed automatic backups', db.settings.backup.on ? 'on' : 'off'); return send(res, 200, {});
    }
    if (p === '/api/backups/run' && m === 'POST') { const f = backupNow(); audit(me.name, 'Made a backup copy', f); return send(res, 200, { name: f }); }
    if (p === '/api/backups/restore' && m === 'POST') {
      const b = await readBody(req); if (!BKRE.test(String(b.name || ''))) return send(res, 400, { error: 'Bad file name' });
      let obj; try { obj = JSON.parse(fs.readFileSync(path.join(BK, b.name), 'utf8')); } catch { return send(res, 404, { error: 'That copy could not be read' }); }
      if (!obj || !Array.isArray(obj.users) || !obj.users.some(u => u.role === 'admin') || !Array.isArray(obj.services)) return send(res, 400, { error: 'That copy looks incomplete' });
      backupNow('pre-restore');
      db = decryptAll(defaults(obj)); histKeys.clear(); db.history.forEach(h => histKeys.add(h.hash + ':' + Math.round(h.at / 1000)));
      sessions.clear(); saveSess(); save(); audit('System', 'Restored a backup copy', b.name + ' (started by ' + me.name + ')'); return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/backups\/([\w.-]+)$/)) && m === 'DELETE') {
      if (!BKRE.test(r[1])) return send(res, 400, { error: 'Bad file name' });
      try { fs.unlinkSync(path.join(BK, r[1])); } catch {} return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/library\/(\w+)\/(\d+)$/)) && m === 'DELETE') {
      const s = arr(db.services.find(x => x.id === r[1])); if (!s) return send(res, 404, { error: 'Not found' });
      const files = new URL(req.url, 'http://x').searchParams.get('files') === '1', ent = s.type === 'sonarr' ? 'series' : 'movie';
      // With its files: the folder goes to the recycle bin, and the title can be put back as it was.
      let e = null;
      if (files && binDays()) {
        const item = await call(s, `/api/v3/${ent}/${r[2]}`).catch(() => null);
        if (item && item.path && fs.existsSync(item.path)) e = binPut([item.path], { kind: 'title', name: cut(item.title + (item.year ? ` (${item.year})` : ''), 200), by: me.name, sid: s.id, app: s.name, restore: { item } });
      }
      try { await call(s, `/api/v3/${ent}/${r[2]}?deleteFiles=${files && !e}`, { method: 'DELETE' }); }
      catch (err) { if (e) { try { BIN.restore(e); } catch {} db.bin = binList().filter(x => x !== e); save(); } throw err; }
      swrDrop('lib:' + s.id);
      audit(me.name, 'Removed from library', (e ? e.name + ' in ' + s.name : s.name + ' item ' + r[2]) + (files ? ' with files' : '') + (e ? ', in the recycle bin' : ''));
      return send(res, 200, { binned: e ? 1 : 0 });
    }
    if ((r = p.match(/^\/api\/unraid\/(\w+)\/logs$/))) {
      const s = svcOf(r[1], 'unraid'), id = new URL(req.url, 'http://x').searchParams.get('id') || '';
      if (!s || !/^[\w:.\-]+$/.test(id)) return send(res, 400, { error: 'Bad request' });
      // The log query differs between Unraid versions, so try the richer one first and fall back; say plainly if none work.
      let lines = null, why = '';
      for (const q of [`{ docker { logs(id: ${JSON.stringify(id)}, tail: 300) { lines { timestamp message } } } }`, `{ docker { logs(id: ${JSON.stringify(id)}, tail: 300) { lines { message } } } }`, `{ docker { logs(id: ${JSON.stringify(id)}) { lines { message } } } }`]) {
        try { const d = await gql(s, q), l = (((d.docker || {}).logs || {}).lines); if (Array.isArray(l)) { lines = l; break; } } catch (e) { why = e.message; }
      }
      if (!lines) return send(res, 502, { error: 'Unraid would not give the log' + (why ? ': ' + cut(why, 200) : '. This Unraid version may not offer container logs through its API.') });
      const text = lines.map(l => (l.timestamp ? String(l.timestamp).replace('T', ' ').replace(/\.\d+Z?$/, '') + '  ' : '') + String(l.message == null ? '' : l.message).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')).join('\n');
      return send(res, 200, { text, empty: !text.trim() });
    }
    if (p === '/api/audit' && m === 'GET') return send(res, 200, db.log.slice(-200).reverse());
    if (p === '/api/services/test' && m === 'POST') {
      const b = await readBody(req), o = db.services.find(x => x.id === b.id) || {};
      const s = { ...o, type: b.type || o.type, url: String(b.url || o.url || '').trim(), apiKey: b.apiKey || o.apiKey || '', user: b.user != null ? b.user : o.user, pass: b.pass || o.pass || '' };
      if (!KINDS.includes(s.type) || !/^https?:\/\//.test(s.url)) return send(res, 400, { error: 'Enter an address starting with http:// or https://' });
      try { const ok = await test(s); return send(res, 200, { ok, message: ok ? 'Connected' : 'It answered, but the key or password was refused, or the address is a different app.' }); }
      catch (e) { return send(res, 200, { ok: false, message: 'Could not reach it (' + ((e.cause && e.cause.code) || e.message) + '). Check the address and port.' }); }
    }
    if ((r = p.match(/^\/api\/services\/(\w+)$/)) && m === 'PUT') {
      const s = db.services.find(x => x.id === r[1]), b = await readBody(req); if (!s) return send(res, 404, { error: 'Not found' });
      if (b.url != null) { if (!/^https?:\/\//.test(b.url)) return send(res, 400, { error: 'The address must start with http:// or https://' }); s.url = b.url.trim(); }
      if (b.name) s.name = cut(b.name, 80); if (b.apiKey) s.apiKey = b.apiKey; if (b.user != null) s.user = cut(b.user, 120); if (b.pass) s.pass = b.pass;
      delete qbCookie[s.id]; save(); audit(me.name, 'Edited an app', s.name); return send(res, 200, pubSvc(s));
    }
    if ((r = p.match(/^\/api\/users\/(\w+)$/)) && m === 'PUT') {
      const u = userOf(r[1]), b = await readBody(req); if (!u) return send(res, 404, { error: 'Not found' });
      if (b.role && ['admin', 'user'].includes(b.role) && b.role !== u.role) {
        if (u.role === 'admin' && db.users.filter(x => x.role === 'admin').length < 2) return send(res, 400, { error: 'There must be at least one admin' });
        u.role = b.role; if (u.role === 'admin') delete u.kids;
      }
      if ('hide' in b) u.hide = cleanHide(b.hide);
      if ('perms' in b) u.perms = b.perms ? Object.fromEntries(['add', 'control', 'remove', 'request'].map(k => [k, b.perms[k] !== false])) : undefined;
      if ('reqLimit' in b) { const q = b.reqLimit || {}, v = k => Math.min(1000, Math.max(0, Math.round(+q[k] || 0))), d = Math.round(+q.days);
        const l = { n: v('n'), movies: v('movies'), tv: v('tv'), days: Math.min(Math.max(d || 7, 1), 365) };
        u.reqLimit = l.n || l.movies || l.tv ? l : undefined; }
      // Guest pass: the profile ends by itself on this day (0: no end).
      if ('guestUntil' in b) { if (u.role === 'admin' && +b.guestUntil) return send(res, 400, { error: 'An admin cannot be a guest.' }); const t = +b.guestUntil || 0; u.guestUntil = t > Date.now() ? Math.min(t, Date.now() + 366 * 864e5) : undefined; delete u.guestEnded; }
      if ('autoApprove' in b) u.autoApprove = !!b.autoApprove;
      if ('require2fa' in b) u.require2fa = !!b.require2fa || undefined;
      if ('kids' in b) { if (b.kids && u.role === 'admin') return send(res, 400, { error: 'An admin cannot be a kids profile.' }); u.kids = b.kids ? { age: Math.min(17, Math.max(0, Math.round(+b.kids.age) || 7)) } : undefined; if (mon.forYou) delete mon.forYou[u.id]; }
      if ('bedtime' in b) { if (b.bedtime && u.role === 'admin') return send(res, 400, { error: 'Admins have no bedtime.' }); u.bedtime = BED.clean(b.bedtime) || undefined; }
      if ('screen' in b) { if (b.screen && u.role === 'admin') return send(res, 400, { error: 'Admins have no screen time limit.' }); u.screen = ST.clean(b.screen) || undefined; }
      if ('dataLimit' in b) { const gb = Math.round(+b.dataLimit || 0); u.dataLimit = gb > 0 ? Math.min(gb, 1e6) : undefined; }
      if ('streamLimit' in b) { u.streamLimit = b.streamLimit == null || b.streamLimit === '' ? undefined : limitGb(b.streamLimit); const e = streamOf(u); if (e) { delete e.warn; delete e.stopErr; } }
      if ('plexName' in b) { const v = cut(b.plexName, 60).trim(); if (v && u.role === 'admin') return send(res, 400, { error: 'Admins sign in with their GoatMediaStackarr password.' }); u.plexName = v || undefined; if (!v) delete u.plex; }
      if ('notify' in b) { const v = String(b.notify || '').trim(); if (v && !/^https?:\/\//i.test(v)) return send(res, 400, { error: 'Enter a web address starting with https://' }); u.notify = v.slice(0, 500); }
      save(); audit(me.name, 'Changed a profile', u.name); return send(res, 200, pubUser(u));
    }
    if (p === '/api/backup' && m === 'POST') {
      const b = await readBody(req); if (String(b.passphrase || '').length < 8) return send(res, 400, { error: 'Choose a passphrase of 8 or more characters' });
      const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', crypto.scryptSync(String(b.passphrase), salt, 32), iv);
      const ct = Buffer.concat([c.update(JSON.stringify({ v: 1, at: Date.now(), db }), 'utf8'), c.final()]);
      audit(me.name, 'Exported a backup', '');
      return send(res, 200, { v: 1, app: 'mediahub', salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: ct.toString('base64') });
    }
    if (p === '/api/restore' && m === 'POST') {
      const b = await readBody(req), k = b.backup || {}; let obj;
      try { const d = crypto.createDecipheriv('aes-256-gcm', crypto.scryptSync(String(b.passphrase || ''), Buffer.from(k.salt, 'base64'), 32), Buffer.from(k.iv, 'base64'));
        d.setAuthTag(Buffer.from(k.tag, 'base64')); obj = JSON.parse(Buffer.concat([d.update(Buffer.from(k.data, 'base64')), d.final()]).toString('utf8')); }
      catch { return send(res, 400, { error: 'Wrong passphrase, or this is not a GoatMediaStackarr backup' }); }
      const n = obj && obj.db;
      if (!n || !Array.isArray(n.users) || !n.users.some(u => u.role === 'admin') || !Array.isArray(n.services)) return send(res, 400, { error: 'That backup looks incomplete' });
      db = defaults({ alerts: null, ...n });
      histKeys.clear(); db.history.forEach(h => histKeys.add(h.hash + ':' + Math.round(h.at / 1000)));
      sessions.clear(); saveSess(); save(); audit('System', 'Restored a backup', 'started by ' + me.name);
      return send(res, 200, {});
    }
    // Ratio and seeding, per tracker: what was uploaded and downloaded (by the torrents still in the apps), and the
    // ones that have not met the tracker's seeding rule yet.
    if (p === '/api/ratio' && m === 'GET') {
      if (adminOnly()) return;
      const l = await ratioItems(), by = new Map(), cfg = seedCfg();
      for (const x of l) { const k = x.host || ''; const t = by.get(k) || { host: k, n: 0, seeding: 0, up: 0, down: 0, risk: 0, stopped: 0 };
        t.n++; t.up += x.up; t.down += x.down; if (x.done && !/paused|stopped|error|missing/i.test(x.state)) t.seeding++; if (x.risk) t.risk++; if (x.stopped) t.stopped++; by.set(k, t); }
      const rule = h => { const r = h && ruleFor(cfg, h); return r ? { tracker: r.tracker, ratio: r.ratio || 0, days: r.days || 0, how: r.how || 'either' } : null; };
      return send(res, 200, { trackers: [...by.values()].map(t => ({ ...t, ratio: t.down ? Math.round(t.up / t.down * 100) / 100 : null, rule: rule(t.host) })).sort((a, b) => b.up - a.up),
        risk: l.filter(x => x.risk).sort((a, b) => (b.stopped - a.stopped) || (a.seedSecs - b.seedSecs)).slice(0, 300).map(x => ({ sid: x.sid, app: x.app, hash: x.hash, name: x.name, host: x.host, need: x.need, stopped: x.stopped, state: x.state, ratio: x.ratio, seedSecs: Math.round(x.seedSecs) })),
        rules: cfg.rules.length > 0 || !!cfg.other });
    }
    // Download rules: stuck downloads, the disk guard, Recyclarr (admins).
    if (p === '/api/gaps/auto' && m === 'PUT') {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      const b = await readBody(req); db.settings.gaps = { ...((db.settings || {}).gaps || {}), auto: !!b.auto }; save(); return send(res, 200, { auto: !!b.auto });
    }
    if (p === '/api/leaving/rules' && m === 'PUT') {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      const b = await readBody(req), r = leaveCfg(), n = (k, lo, hi) => k in b ? Math.min(hi, Math.max(lo, Math.round(+b[k] || 0))) : r[k];
      db.settings.leaving = { on: 'on' in b ? !!b.on : r.on, days: n('days', 7, 3650), unwatchedDays: n('unwatchedDays', 0, 3650), freePct: n('freePct', 0, 90), warn: n('warn', 1, 60),
        movies: 'movies' in b ? !!b.movies : r.movies, shows: 'shows' in b ? !!b.shows : r.shows };
      save(); audit(me.name, 'Changed the space rules', db.settings.leaving.on ? 'on' : 'off');
      leavingTick(true).catch(() => {}); return send(res, 200, leaveCfg());
    }
    if (p === '/api/livetv/lists' && (m === 'POST' || m === 'DELETE')) {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      const b = await readBody(req), c = liveCfg();
      if (m === 'DELETE') c.lists = c.lists.filter(l => l.id !== b.id);
      else {
        const url = String(b.url || '').trim(); if (!/^https?:\/\/\S+$/i.test(url)) return send(res, 400, { error: 'A channel list is an http(s) address of an M3U file' });
        if (c.lists.some(l => l.url === url)) return send(res, 400, { error: 'That list is here already' });
        if (c.lists.length >= 20) return send(res, 400, { error: '20 lists at most' });
        let n = 0; try { const r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status); n = LIVE.parseM3u(await r.text()).length; } catch (e) { return send(res, 400, { error: 'Could not read that list: ' + e.message }); }
        if (!n) return send(res, 400, { error: 'That address has no channels (it is not an M3U list)' });
        const epg = String(b.epg || '').trim();
        c.lists.push({ id: uid(), name: cut(String(b.name || '').trim() || url.replace(/^.*\//, ''), 60), url, epg: /^https?:\/\//.test(epg) ? epg : '', at: Date.now() });
      }
      db.settings.livetv = c; swrDrop('livetv'); save(); audit(me.name, m === 'DELETE' ? 'Removed a channel list' : 'Added a channel list', b.name || b.url || b.id || '');
      const jf = m === 'POST' ? await liveToJellyfin().catch(() => []) : [];
      return send(res, 200, { ok: true, jellyfin: jf });
    }
    // ---------- Wake and sleep the server.
    if (p === '/api/power' && m === 'GET') {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      const c = powerCfg(), k = powerKey();
      return send(res, 200, { on: c.on, from: c.from, to: c.to, idle: c.idle, wake: c.wake, host: c.host, guess: defaultGateway(), user: c.user, mac: c.mac, pub: k.pub, slept: c.slept || 0, error: c.error || '', busy: mon.powerBusy || [] });
    }
    if (p === '/api/power' && m === 'PUT') {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      const b = await readBody(req), c = powerCfg(), hm = v => /^\d\d:\d\d$/.test(String(v)) ? String(v) : '';
      if ('mac' in b && b.mac && !POWER.mac(b.mac)) return send(res, 400, { error: 'That is not a MAC address (six pairs like aa:bb:cc:dd:ee:ff)' });
      db.settings.power = { ...((db.settings || {}).power || {}), on: 'on' in b ? !!b.on : c.on, from: hm(b.from) || c.from, to: hm(b.to) || c.to, wake: 'wake' in b ? hm(b.wake) : c.wake,
        idle: 'idle' in b ? Math.min(240, Math.max(10, Math.round(+b.idle) || 30)) : c.idle, host: 'host' in b ? cut(String(b.host || '').trim(), 120) : c.host, user: 'user' in b ? cut(String(b.user || 'root').trim(), 40) || 'root' : c.user,
        mac: 'mac' in b ? POWER.mac(b.mac) : c.mac, error: '' };
      save(); audit(me.name, 'Changed wake and sleep', db.settings.power.on ? 'on' : 'off'); return send(res, 200, { ok: true });
    }
    if (p === '/api/power/test' && m === 'POST') {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      try { const out = await sshRun('uname -n; command -v rtcwake >/dev/null && echo rtcwake; cat /sys/power/state'); return send(res, 200, { ok: true, host: out.split('\n')[0], rtcwake: /rtcwake/.test(out), states: (out.split('\n').pop() || '') }); }
      catch (e) { return send(res, 400, { error: `Could not reach the computer with the key: ${e.message}. Add the key to its SSH keys first.` }); }
    }
    if (p === '/api/power/sleep' && m === 'POST') {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      const c = powerCfg(), wakeAt = c.wake ? POWER.nextAt(c.wake) : 0; audit(me.name, 'Put the server to sleep', wakeAt ? 'wakes at ' + c.wake : '');
      send(res, 200, { ok: true, wakeAt });
      setTimeout(() => sshRun(POWER.command(wakeAt), 20000).catch(e => { db.settings.power.error = e.message; save(); }), 1500);
      return;
    }
    // Ratio keeper: the trackers and their standing; turning it on or off; each tracker's minimum and profile numbers.
    if (p === '/api/ratiokeeper' && m === 'GET') {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      const c = rkCfg(); return send(res, 200, { on: c.on, prowlarr: c.prowlarr, keep: c.keep, prowlarrHere: !!db.services.find(x => x.type === 'prowlarr'), trackers: rkRows() });
    }
    if (p === '/api/ratiokeeper' && m === 'PUT') {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      const b = await readBody(req), c = rkCfg(), wasManaging = c.on && c.prowlarr;
      for (const k of ['on', 'prowlarr', 'keep']) if (k in b) c[k] = !!b[k];
      if (b.tracker && typeof b.tracker.site === 'string') {
        const site = RK.siteOf(b.tracker.site), t = c.trackers[site] || (c.trackers[site] = {}), gb = v => Math.max(0, Math.min(1e7, +v || 0)) * RK.GB;
        if ('min' in b.tracker) t.min = Math.max(0.1, Math.min(10, +b.tracker.min || 1));
        if ('baseUp' in b.tracker || 'baseDown' in b.tracker) {
          // The profile page's numbers now: what was counted until now is in them already, so counting starts again.
          t.baseUp = gb(b.tracker.baseUp); t.baseDown = gb(b.tracker.baseDown); t.baseAt = Date.now();
          const cnt = rkCounts().trk[site]; if (cnt) { cnt.up = 0; cnt.down = 0; }
        }
        if ('indexerId' in b.tracker) { t.indexerId = +b.tracker.indexerId || 0; if (t.orig) delete t.orig; }
        if ('name' in b.tracker) t.name = cut(String(b.tracker.name || ''), 60);
      }
      db.settings.ratio = c; save(); audit(me.name, 'Changed the ratio keeper', c.on ? 'on' : 'off');
      if (wasManaging && !(c.on && c.prowlarr)) await ratioRestore().catch(() => {});
      if (c.on) { mon.ratioT = 0; ratioTick().catch(() => {}); }
      return send(res, 200, { ok: true });
    }
    if (p === '/api/ratiokeeper/indexers' && m === 'GET') {
      if (me.role !== 'admin') return send(res, 403, { error: 'Admins only' });
      const { list } = await rkIndexers(); return send(res, 200, list.map(x => ({ id: x.id, name: x.name, sites: x.sites, freeleech: !!RK.freeleechField(x.raw.fields) })));
    }
    if (p === '/api/dlrules' && m === 'GET') {
      if (adminOnly()) return;
      return send(res, 200, { stuck: stuckCfg(), stuckLog: (db.stuckLog || []).slice(0, 20), disk: diskCfg(), disks: diskFree(), diskPaused: db.diskPaused ? { at: db.diskPaused.at, disk: db.diskPaused.disk } : null,
        recyclarr: recyCfg(), recyLast: db.recyLast || null, recyRunning: !!recyRun, recyApps: db.services.filter(s => (s.type === 'sonarr' || s.type === 'radarr') && s.apiKey).map(s => s.name) });
    }
    if (p === '/api/dlrules' && m === 'PUT') {
      if (adminOnly()) return;
      const b = await readBody(req), n = (v, lo, hi, d) => Math.min(hi, Math.max(lo, Number.isFinite(+v) ? +v : d));
      if (b.stuck) { const c = stuckCfg(); db.settings.stuck = { on: !!b.stuck.on, hours: n(b.stuck.hours, 1, 168, c.hours), meta: b.stuck.meta !== false, stalled: b.stuck.stalled !== false, onlyArr: b.stuck.onlyArr !== false, block: !!b.stuck.block, search: !!b.stuck.search, unreg: 'unreg' in b.stuck ? b.stuck.unreg !== false : c.unreg }; }
      if (b.disk) { const c = diskCfg(); db.settings.diskGuard = { on: !!b.disk.on, minGB: n(b.disk.minGB, 1, 10000, c.minGB) }; }
      if (b.recyclarr) {
        const c = recyCfg(), was = c.on;
        db.settings.recyclarr = { on: !!b.recyclarr.on, sonarr: RECY_PROFILES.sonarr[b.recyclarr.sonarr] ? b.recyclarr.sonarr : c.sonarr, radarr: RECY_PROFILES.radarr[b.recyclarr.radarr] ? b.recyclarr.radarr : c.radarr };
        if (db.settings.recyclarr.on && !was) recySync(me.name);
      }
      save(); audit(me.name, 'Changed the download rules', Object.keys(b).join(', '));
      if (b.disk) diskGuard().catch(() => {});
      return send(res, 200, { ok: true });
    }
    if (p === '/api/saver' && m === 'GET') { if (adminOnly()) return; if (saverCfg().on && !saverQueue.at) saverCandidates(true); return send(res, 200, saverStatus()); }
    if (p === '/api/saver' && m === 'PUT') {
      if (adminOnly()) return;
      const b = await readBody(req), c = saverCfg(), n = (v, lo, hi, d) => Math.min(hi, Math.max(lo, Number.isFinite(+v) ? +v : d));
      db.settings.saver = { on: !!b.on, start: Math.round(n(b.start, 0, 23, c.start)), end: Math.round(n(b.end, 0, 24, c.end)) % 24, minGB: n(b.minGB, 0.1, 500, c.minGB),
        quality: ['smaller', 'balanced', 'best'].includes(b.quality) ? b.quality : c.quality, hw: ['auto', 'cpu', 'vaapi', 'nvenc'].includes(b.hw) ? b.hw : c.hw,
        folders: (Array.isArray(b.folders) ? b.folders : []).map(String).filter(f => saverFolders().includes(f)), skipSeeding: b.skipSeeding !== false, minSave: n(b.minSave, 5, 60, c.minSave) };
      // Changed what counts: the files it gave up on are looked at again.
      if (b.minGB !== c.minGB || b.quality !== c.quality || b.minSave !== c.minSave || b.skipSeeding !== c.skipSeeding) saverSt().skip = {};
      if (!db.settings.saver.on) saverForce = false;
      save(); saverCandidates(true); audit(me.name, 'Changed the Space saver', db.settings.saver.on ? `on, ${db.settings.saver.start}:00 to ${db.settings.saver.end}:00` : 'off');
      return send(res, 200, saverStatus());
    }
    if (p === '/api/saver/run' && m === 'POST') { if (adminOnly()) return; if (!saverCfg().on) return send(res, 400, { error: 'Switch the Space saver on first' }); saverForce = true; saverHold = false; saverCandidates(true); saverTick().catch(() => {}); return send(res, 200, saverStatus()); }
    if (p === '/api/saver/pause' && m === 'POST') { if (adminOnly()) return; saverForce = false; saverHold = true; if (saverJob) { saverJob.stop = true; try { saverJob.proc.kill('SIGTERM'); } catch {} } audit(me.name, 'Paused the Space saver', 'until the next night'); return send(res, 200, saverStatus()); }
    if (p === '/api/dlrules/recyclarr' && m === 'POST') { if (adminOnly()) return; recySync(me.name); return send(res, 202, { running: true }); }
    if (p === '/api/pubstop' && m === 'GET') { if (adminOnly()) return; return send(res, 200, { ...pubStopCfg(), log: (db.pubLog || []).slice(0, 20) }); }
    if (p === '/api/pubstop' && m === 'PUT') {
      if (adminOnly()) return;
      const b = await readBody(req);
      db.settings.pubStop = { on: !!b.on, cats: (Array.isArray(b.cats) ? b.cats : []).map(c => String(c).trim()).filter(Boolean).slice(0, 50), action: b.action === 'remove' ? 'remove' : 'stop' }; save();
      audit(me.name, 'Changed stopping public torrents', db.settings.pubStop.on ? 'on' + (db.settings.pubStop.cats.length ? ' for ' + db.settings.pubStop.cats.join(', ') : ', every category') : 'off');
      if (db.settings.pubStop.on) pubStop().catch(() => {});
      return send(res, 200, { ...pubStopCfg(), log: (db.pubLog || []).slice(0, 20) });
    }
    if (p === '/api/seedgoals' && m === 'GET') return send(res, 200, { cfg: seedCfg(), log: (db.seedLog || []).slice(0, 50), last: db.seedLast || null, every: Math.round(SEED_MS / 60000), presets: SEED_PRESETS });
    // Your private trackers in Prowlarr, each with the rules known for it (or for the site software it runs on).
    if (p === '/api/seedgoals/suggest' && m === 'GET') {
      const pr = db.services.find(x => x.type === 'prowlarr' && x.managed) || db.services.find(x => x.type === 'prowlarr'); if (!pr) return send(res, 200, { list: [], prowlarr: false });
      const l = await ext(pr, '/api/v1/indexer').catch(() => []), cfg = seedCfg();
      const list = (Array.isArray(l) ? l : []).filter(x => x.privacy !== 'public' && x.protocol !== 'usenet').map(x => {
        const sites = [...new Set((x.indexerUrls || [x.baseUrl]).filter(Boolean).map(u => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } }).filter(Boolean))];
        const kind = [x.implementation, x.implementationName, x.definitionName].filter(Boolean).join(' ');
        const pre = SEED.presetFor({ name: x.name, sites, kind });
        const tracker = (pre && pre.tracker) || sites[0] || '';
        const have = cfg.rules.find(r => r.tracker && (sites.some(s => s.includes(r.tracker) || r.tracker.includes(s)) || (pre && r.tracker === pre.tracker)));
        return { id: x.id, name: cut(x.name, 80), sites, tracker, have: !!have, preset: pre ? { ...pre, match: undefined, re: undefined, tracker } : null };
      }).sort((a, b) => a.name.localeCompare(b.name));
      return send(res, 200, { list, prowlarr: true });
    }
    if (p === '/api/seedgoals' && m === 'PUT') {
      const b = await readBody(req), num = (v, mx) => Math.min(mx, Math.max(0, Math.round((+v || 0) * 100) / 100));
      const rule = x => ({ tracker: cut(String(x.tracker || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, ''), 100), ratio: num(x.ratio, 100), days: num(x.days, 3650), how: x.how === 'both' ? 'both' : 'either', bonus: Math.round(num(x.bonus, 1000)), pts: num(x.pts, 100), model: SEED.MODELS[x.model] ? x.model : 'each', minSeeds: Math.round(num(x.minSeeds, 100)), activeDays: Math.round(num(x.activeDays, 3650)) });
      const rules = (Array.isArray(b.rules) ? b.rules : []).map(rule).filter(r => r.tracker && (r.ratio > 0 || r.days > 0)).slice(0, 100);
      const cats = [...new Set((Array.isArray(b.cats) ? b.cats : []).map(c => cut(String(c).trim(), 100)).filter(Boolean))].slice(0, 30);
      if (b.on && !cats.length) return send(res, 400, { error: 'Choose at least one category' });
      const other = b.other && (+b.other.ratio > 0 || +b.other.days > 0) ? (({ ratio, days, how }) => ({ ratio, days, how }))(rule({ ...b.other, tracker: 'x' })) : null;
      // Public trackers are *Stop or remove public torrents when done*'s now: this stays off.
      const u = b.pub || {}, pub = { on: false, now: u.now !== false, ratio: num(u.ratio, 100), days: num(u.days, 3650), how: u.how === 'both' ? 'both' : 'either', act: u.act === 'stop' ? 'stop' : 'remove' };
      if (pub.on && !pub.now && !(pub.ratio > 0) && !(pub.days > 0)) pub.now = true;
      const alias = {}; for (const [k, v] of Object.entries(b.alias && typeof b.alias === 'object' ? b.alias : {}).slice(0, 100)) { const h = RK.siteOf(cut(k, 100)), t = rule({ tracker: v }).tracker; if (h && h !== '__proto__' && rules.some(r => r.tracker === t)) alias[h] = t; }
      db.settings.seedGoals = { on: !!b.on, cats, xseed: b.xseed !== false, alias, files: b.files !== false, rules, other, done: !!b.done, act: b.act === 'stop' ? 'stop' : 'remove', pub }; mon.seedT = 0; save();
      audit(me.name, 'Changed tracker seeding goals', `${b.on ? 'on' : 'off'}, ${rules.length} trackers`); return send(res, 200, { cfg: seedCfg() });
    }
    // What the rules would do right now, and every tracker seen, without removing anything.
    if (p === '/api/seedgoals/check' && m === 'GET') {
      await privScan(true).catch(() => {});
      const cfg = seedCfg(), { rows, bonus, active, errors } = await seedCheck(true), ORD = ['due', 'import', 'stopped', 'norule', 'bonus', 'rare', 'ratio', 'tag', 'seeding', 'done'];
      const hosts = [...new Set(rows.map(r => r.host).filter(Boolean))].sort(), counts = {}, groups = {};
      for (const r of rows) { counts[r.fate] = (counts[r.fate] || 0) + 1; (groups[r.fate] = groups[r.fate] || []).push(r); }
      // Which goal each address belongs to, for the ones that are not simply the tracker's own name.
      const seen = [...new Set(hosts.map(h => RK.siteOf(h)))].filter(h => privOf(h) !== false).map(site => { const r = ownRule(cfg, site); return { site, tracker: r ? r.tracker : '', name: ((db.trkSites || {})[site] || {}).name || '', hand: !!cfg.alias[site], n: rows.filter(x => RK.siteOf(x.host) === site).length }; });
      const show = ORD.flatMap(k => (groups[k] || []).sort((a, b2) => k === 'due' ? (a.added - b2.added) : a.name.localeCompare(b2.name)).slice(0, 100));
      return send(res, 200, { hosts: hosts.filter(h => privOf(h) !== false), pubHosts: hosts.filter(h => privOf(h) === false), seen, counts, errors, rows: show.map(r => ({ sid: r.sid, hash: r.hash, name: r.name, app: r.app, cat: r.cat, host: r.host, added: r.added, ratio: Math.round(r.ratio * 100) / 100, days: Math.floor(r.seedSecs / 864) / 100,
        rule: r.rule ? { tracker: r.rule.tracker, ratio: r.rule.ratio || 0, days: r.rule.days || 0, how: r.rule.how || 'either', now: !!r.rule.now, act: r.rule.act || '' } : null, priv: privOf(r.host), fate: r.fate, why: r.why, act: r.act || '', cross: !!r.cross, met: r.met, importing: r.importing, size: r.size, bonus: !!r.bonus, rare: !!r.rare, keepFor: r.keepFor || '', seeding: SEEDING_STATE.test(r.state) })), bonus, active, models: Object.fromEntries(Object.entries(SEED.MODELS).map(([k, v]) => [k, v.name])) });
    }
    // One click: all that are due ({ all: true }), or the ones chosen ({ items: [{ sid, hash }] }).
    if (p === '/api/seedgoals/run' && m === 'POST') {
      const b = await readBody(req), items = (Array.isArray(b.items) ? b.items : []).slice(0, 500).map(x => String((x || {}).sid || '') + String((x || {}).hash || ''));
      if (!b.all && !items.length) return send(res, 400, { error: 'Choose at least one torrent' });
      const r2 = await seedRun(b.all ? 'due' : new Set(items)); audit(me.name, 'Removed seeded torrents by hand', String(r2.removed.length));
      return send(res, 200, { removed: r2.removed.map(x => ({ name: x.name, why: x.why, stopped: !!x.stopped })), errors: r2.errors });
    }
    if (p === '/api/seedrules' && m === 'GET') { await seedRulesMigrate().catch(() => {}); return send(res, 200, { rules: db.seedRules, log: (db.seedRuleLog || []).slice(0, 20) }); }
    if (p === '/api/seedrules' && m === 'PUT') {
      const b = await readBody(req), ok = x => db.services.some(s => s.id === x.sid && s.type === 'qbittorrent');
      await seedRulesMigrate();
      db.seedRules = (Array.isArray(b.rules) ? b.rules : []).filter(ok).slice(0, 50).map(seedRuleClean).filter(r => r.ratio > 0 || r.days > 0);
      save(); audit(me.name, 'Changed seeding rules', db.seedRules.length + ' rules'); seedRulesRun().catch(() => {});
      return send(res, 200, { rules: db.seedRules });
    }
    if ((r = p.match(/^\/api\/qb\/(\w+)\/schedule$/)) && m === 'POST') {
      const b = await readBody(req), s = svcOf(r[1], 'qbittorrent'); if (!s) return send(res, 404, { error: 'Not found' });
      const hm = v => { const q = /^(\d{1,2}):(\d{2})$/.exec(String(v)); return q && +q[1] < 24 && +q[2] < 60 ? [+q[1], +q[2]] : [0, 0]; }, f = hm(b.from), to = hm(b.to);
      await qb(s, '/api/v2/app/setPreferences', { json: JSON.stringify({ scheduler_enabled: !!b.on, schedule_from_hour: f[0], schedule_from_min: f[1], schedule_to_hour: to[0], schedule_to_min: to[1],
        scheduler_days: Math.min(9, Math.max(0, +b.days || 0)) }) });
      audit(me.name, 'Changed the speed schedule', s.name); return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/unraid\/(\w+)\/parity$/)) && m === 'POST') {
      const s = svcOf(r[1], 'unraid'), b = await readBody(req), ops = { start: 'start(correct: false)', cancel: 'cancel', pause: 'pause', resume: 'resume' };
      if (!s || !ops[b.op]) return send(res, 400, { error: 'Bad request' });
      await gql(s, `mutation { parityCheck { ${ops[b.op]} } }`); audit(me.name, 'Parity check: ' + b.op, s.name); return send(res, 200, {});
    }
    if ((r = p.match(/^\/api\/plex\/(\w+)\/terminate$/)) && m === 'POST') {
      const s = svcOf(r[1], 'plex'), b = await readBody(req); if (!s || !/^[\w-]{1,80}$/.test(b.session || '')) return send(res, 400, { error: 'Bad request' });
      await plex(s, `/status/sessions/terminate?sessionId=${encodeURIComponent(b.session)}&reason=${encodeURIComponent(cut(b.reason || 'Stopped by the server owner', 200))}`);
      audit(me.name, 'Ended a Plex stream', s.name); return send(res, 200, {});
    }
    if (p === '/api/users' && m === 'GET') return send(res, 200, db.users.map(pubUser));
    // ---------- Tracker sites (the site browser) and searching trackers through Prowlarr; admins only ----------
    if (p === '/api/sites' && m === 'GET') return send(res, 200, db.sites.map(pubSite));
    if ((p === '/api/sites' && m === 'POST') || ((r = p.match(/^\/api\/sites\/(\w+)$/)) && m === 'PUT')) {
      const b = await readBody(req), x = r ? db.sites.find(y => y.id === r[1]) : { id: uid(), jar: {} };
      if (!x) return send(res, 404, { error: 'Not found' });
      let u = String(b.url == null ? x.url || '' : b.url).trim(); if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
      let url; try { url = new URL(u); } catch { return send(res, 400, { error: 'Enter the site address, like https://iptorrents.com' }); }
      if (!/^https?:$/.test(url.protocol)) return send(res, 400, { error: 'Enter the site address, like https://iptorrents.com' });
      if (await privateHost(url.host)) return send(res, 400, { error: 'The site browser only opens sites on the internet.' });
      x.url = url.href; x.name = cut(String(b.name == null ? x.name || '' : b.name).trim() || url.hostname.replace(/^www\./, ''), 60);
      if ('vpn' in b || !r) x.vpn = b.vpn !== false; if ('category' in b) x.category = cut(String(b.category || '').trim(), 100);
      if (r) siteCache.clear(x.id + '|');
      if (!r) db.sites.push(x); save(); audit(me.name, r ? 'Changed a tracker site' : 'Added a tracker site', `${x.name}${x.vpn ? ' (through the VPN)' : ''}`); return send(res, 200, pubSite(x));
    }
    if ((r = p.match(/^\/api\/sites\/(\w+)$/)) && m === 'DELETE') { const x = db.sites.find(y => y.id === r[1]); db.sites = db.sites.filter(y => y.id !== r[1]); siteCache.clear(r[1] + '|'); for (const [k, v] of siteTokens) if (v.site === r[1]) siteTokens.delete(k); save(); if (x) audit(me.name, 'Removed a tracker site', x.name); return send(res, 200, {}); }
    if ((r = p.match(/^\/api\/sites\/(\w+)\/(open|signout)$/)) && m === 'POST') {
      const x = db.sites.find(y => y.id === r[1]); if (!x) return send(res, 404, { error: 'Not found' });
      if (r[2] === 'signout') { x.jar = {}; siteCache.clear(x.id + '|'); save(); return send(res, 200, pubSite(x)); }
      const b = await readBody(req); return send(res, 200, { url: siteOpen(x, me.id, /^https?:\/\//i.test(b.to || '') ? String(b.to) : '') });
    }
    // A tracker page from a search result: opened in the site browser when one of your sites is that tracker.
    if (p === '/api/sites/open-url' && m === 'POST') {
      const b = await readBody(req); let u; try { u = new URL(String(b.url || '')); } catch { return send(res, 400, { error: 'Bad address' }); }
      const host = u.hostname.replace(/^www\./, ''), x = db.sites.find(y => { try { const h = new URL(y.url).hostname.replace(/^www\./, ''); return h === host || host.endsWith('.' + h) || h.endsWith('.' + host); } catch { return false; } });
      return send(res, 200, x ? { url: siteOpen(x, me.id, u.href), site: x.name } : { url: u.href, direct: true });
    }
    // The trackers in Prowlarr, to search one of them on its own.
    if (p === '/api/trackers/indexers' && m === 'GET') {
      const pr = db.services.find(x => x.type === 'prowlarr' && x.managed) || db.services.find(x => x.type === 'prowlarr'); if (!pr) return send(res, 200, []);
      const l = await ext(pr, '/api/v1/indexer').catch(() => []);
      return send(res, 200, (Array.isArray(l) ? l : []).filter(x => x.enable !== false).map(x => ({ id: x.id, name: cut(x.name, 80), protocol: x.protocol || '' })).sort((a, b) => a.name.localeCompare(b.name)));
    }
    if (p === '/api/trackers/search' && m === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, term = cut(q.get('q') || '', 200).trim(), pr = db.services.find(x => x.type === 'prowlarr' && x.managed) || db.services.find(x => x.type === 'prowlarr');
      if (!pr) return send(res, 400, { error: 'Searching trackers needs Prowlarr, with your trackers added to it (Indexers).' });
      if (!term) return send(res, 400, { error: 'Type what to look for' });
      const cat = { movie: '&categories=2000', tv: '&categories=5000' }[q.get('type')] || '', ix = /^\d+$/.test(q.get('indexer') || '') ? '&indexerIds=' + q.get('indexer') : '';
      const l = await ext(pr, `/api/v1/search?query=${encodeURIComponent(term)}&type=search&limit=100&offset=0${cat}${ix}`);
      // Ratio keeper: each result says whether it is good for that tracker's ratio, ok, or one to avoid.
      const rkOn = rkCfg().on, rkByIx = new Map(rkOn ? rkRows().filter(r => r.indexerId && r.down > 0).map(r => [r.indexerId, r]) : []);
      return send(res, 200, (Array.isArray(l) ? l : []).sort((a, b) => (b.seeders || 0) - (a.seeders || 0)).slice(0, 100).map(x => {
        if (grabCache.size > 600) grabCache.clear(); const id = uid(); grabCache.set(id, { u: x.magnetUrl || x.downloadUrl, title: x.title, indexer: x.indexer });
        const rkx = rkOn ? (rkByIx.get(x.indexerId) || null) : null, jd = rkOn && (x.protocol || 'torrent') === 'torrent' ? RK.judge(x, rkx) : null;
        return { id, title: cut(x.title, 300), size: x.size || 0, seeders: x.seeders || 0, leechers: x.leechers || 0, indexer: cut(x.indexer, 60), indexerId: x.indexerId || 0,
          ...(jd ? { ratio: { verdict: jd.verdict, why: jd.why.slice(0, 3), tracker: rkx ? { status: rkx.status, ratio: rkx.ratio, buffer: rkx.buffer } : null } } : {}),
          free: x.downloadVolumeFactor === 0 || (x.indexerFlags || []).map(f => String(f).toLowerCase()).includes('freeleech'),
          date: x.publishDate || '', info: /^https?:\/\//.test(x.infoUrl || '') ? String(x.infoUrl).slice(0, 600) : '', poster: /^https?:\/\//.test(x.posterUrl || '') ? String(x.posterUrl).slice(0, 600) : '', imdb: x.imdbId ? 'tt' + String(x.imdbId).replace(/^tt/, '').padStart(7, '0') : '' };
      }));
    }
    if (p === '/api/trackers/grab' && m === 'POST') {
      const b = await readBody(req), g = grabCache.get(String(b.id || '')); if (!g || !g.u) return send(res, 400, { error: 'Search again; that result is too old.' });
      const site = { name: g.indexer || 'Tracker search', category: cut(String(b.category || '').trim(), 100) };
      if (/^magnet:/i.test(g.u)) await siteAdd(site, { magnet: g.u, name: g.title });
      else {
        // Prowlarr's own download link: Prowlarr fetches the file from the tracker (through the VPN when Prowlarr uses it).
        const x = await fetch(g.u, { redirect: 'manual', signal: AbortSignal.timeout(45000) });
        const loc = x.headers.get('location') || '';
        if (x.status >= 300 && x.status < 400 && /^magnet:/i.test(loc)) await siteAdd(site, { magnet: loc, name: g.title });
        else { const buf = Buffer.from(await x.arrayBuffer()); if (!x.ok || buf[0] !== 0x64) return send(res, 502, { error: 'The tracker did not send a torrent file (' + x.status + ').' }); await siteAdd(site, { buf, name: g.title + '.torrent' }); }
      }
      return send(res, 200, {});
    }
    // Streaming this month for everyone (profiles and media-server accounts that match no profile), and the defaults.
    if (p === '/api/streaming' && m === 'GET') {
      const cfg = streamCfg(), mk = new URL(req.url, 'http://x').searchParams.get('month') || monthKey(), month = (db.streamUse || {})[mk] || {};
      const rows = Object.entries(month).map(([k, e]) => { const u = k.startsWith('@') ? null : userOf(k); return { id: u ? u.id : '', name: u ? u.name : e.n, profile: !!u, bytes: streamUsed(e, cfg), all: e.b, wan: e.w, limitGb: u ? streamLimitOf(u) : 0 }; });
      for (const u of db.users) if (!month[u.id]) rows.push({ id: u.id, name: u.name, profile: true, bytes: 0, all: 0, wan: 0, limitGb: streamLimitOf(u) });
      return send(res, 200, { month: mk, months: Object.keys(db.streamUse || {}).sort(), ...cfg, resets: nextMonth(), users: rows.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name)) });
    }
    if (p === '/api/streaming' && m === 'PUT') {
      const b = await readBody(req), c = { ...streamCfg() };
      if ('defaultGb' in b) c.defaultGb = limitGb(b.defaultGb);
      if ('wanOnly' in b) c.wanOnly = !!b.wanOnly;
      db.settings.stream = c; for (const e of Object.values((db.streamUse || {})[monthKey()] || {})) { delete e.warn; delete e.stopErr; }
      save(); audit(me.name, 'Changed streaming limits', `${c.defaultGb ? c.defaultGb + ' GB a month' : 'no limit'}${c.wanOnly ? ', outside the home only' : ''}`); return send(res, 200, c);
    }
    if ((r = p.match(/^\/api\/users\/(\w+)\/usage$/)) && m === 'GET') { const u = userOf(r[1]); if (!u) return send(res, 404, { error: 'Not found' }); return send(res, 200, await usageOf(u)); }
    if (p === '/api/users' && m === 'POST') {
      const b = await readBody(req);
      if (!b.name || (b.password || '').length < 8) return send(res, 400, { error: 'Enter a name and a password of 8+ characters' });
      if (db.users.some(u => u.name.toLowerCase() === b.name.toLowerCase())) return send(res, 400, { error: 'That name is taken' });
      const u = mkUser(b.name, b.password, b.role === 'admin' ? 'admin' : 'user'); if (b.email && require('./lib/smtp').ADDR.test(String(b.email).trim())) u.email = cut(b.email, 120).trim(); db.users.push(u); save(); audit(me.name, 'Added a profile', u.name); return send(res, 200, pubUser(u));
    }
    if ((r = p.match(/^\/api\/users\/(\w+)\/access$/)) && m === 'PUT') {
      const u = db.users.find(x => x.id === r[1]); if (!u) return send(res, 404, { error: 'Not found' });
      u.access = ((await readBody(req)).access || []).filter(a => db.services.some(s => s.id === a)); save(); return send(res, 200, pubUser(u));
    }
    if ((r = p.match(/^\/api\/users\/(\w+)$/)) && m === 'DELETE') {
      if (r[1] === me.id) return send(res, 400, { error: "You can't delete yourself" });
      const gone = userOf(r[1]); db.users = db.users.filter(u => u.id !== r[1]); for (const [k, v] of [...sessions]) if (v.uid === r[1]) sessions.delete(k);
      if (gone) try { fs.unlinkSync(avFile(gone)); } catch {}
      saveSess(); save(); if (gone) audit(me.name, 'Deleted a profile', gone.name); return send(res, 200, {});
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) { if (e && e.plain) return send(res, 502, { error: e.message }); console.error(req.method, p, e); send(res, 500, { error: 'Server error: ' + e.message }); }
}).listen(PORT, () => console.log('GoatMediaStackarr running' + (DEMO ? ' in demo mode' : '') + ' on port ' + PORT));
// Live updates in the engines' own pages (Sonarr and Radarr use WebSockets) go through the same sign-in check.
goatServer.on('upgrade', (req, sock, head) => {
  const t = goatTarget(req.url);
  if (!t || !(goatAdmin(req) || goatKeyOk(req, t))) { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
  const up = require('net').connect(t.port, '127.0.0.1', () => {
    const h = goatHeaders(req, t);
    up.write(`${req.method} ${t.path} HTTP/1.1\r\n` + Object.entries(h).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n');
    if (head && head.length) up.write(head);
    up.pipe(sock); sock.pipe(up);
  });
  const done = () => { up.destroy(); sock.destroy(); };
  up.on('error', done); sock.on('error', done);
});
const MON_MS = Math.max(500, +process.env.MONITOR_MS || 30000), REQ_MS = process.env.REQ_REFRESH_MS != null ? +process.env.REQ_REFRESH_MS : 15000;
setInterval(() => monitor().catch(() => {}), MON_MS);
setInterval(seedTick, MON_MS);
// ---------- Chat bots (lib/bots.js): each one acts as the linked profile, through this same API ----------
const botTok = {};
async function botApi(u, method, pth, body) {
  let t = botTok[u.id]; if (!t || !sessions.has(th(t))) { t = botTok[u.id] = crypto.randomBytes(24).toString('hex'); sessions.set(th(t), { uid: u.id, at: Date.now(), seen: Date.now(), ua: 'chat bot', ip: 'chat', bot: true }); }
  const r = await fetch(`http://127.0.0.1:${PORT}${pth}`, { method, headers: { Cookie: 'sid=' + t, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(100000) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}

// ---------- Trakt and Letterboxd: each person can connect their own. Trakt: the watchlist both ways (what is added or
// removed on one side follows on the other) and what they watched in Plex goes to their Trakt history. Letterboxd: the
// watchlist (public) comes in. New watchlist items go through the normal watchlist, so "ask for it straight away" works.
const TRAKT = () => String(process.env.TRAKT_URL || (DEMO ? `http://127.0.0.1:${PORT}/__demo/trakt` : 'https://api.trakt.tv')).replace(/\/+$/, '');
const LBX = () => String(process.env.LETTERBOXD_URL || 'https://letterboxd.com').replace(/\/+$/, '');
const traktApp = () => { const t = ((db.settings || {}).lists || {}).trakt || {}; return { id: String(t.id || ''), secret: String(t.secret || '') }; };
const traktPending = new Map();
async function traktCall(u, method, pth, body) {
  const app = traktApp(), tk = u.trakt || {};
  if (tk.exp && tk.exp - Date.now() < 7 * 864e5 && tk.refresh) {   // keep the sign-in fresh (Trakt's last 3 months)
    const r = await fetch(TRAKT() + '/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ refresh_token: tk.refresh, client_id: app.id, client_secret: app.secret, redirect_uri: 'urn:ietf:wg:oauth:2.0:oob', grant_type: 'refresh_token' }) });
    if (r.ok) { const d = await r.json(); Object.assign(tk, { token: d.access_token, refresh: d.refresh_token, exp: Date.now() + (+d.expires_in || 7776000) * 1000 }); save(); }
  }
  const r = await fetch(TRAKT() + pth, { method, signal: AbortSignal.timeout(20000), body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json', 'trakt-api-version': '2', 'trakt-api-key': app.id, Authorization: 'Bearer ' + (tk.token || ''), 'User-Agent': 'GoatMediaStackarr' } });
  if (r.status === 401) { tk.error = 'Trakt signed this app out. Connect it again.'; save(); throw new Error(tk.error); }
  if (!r.ok) throw new Error('Trakt answered ' + r.status);
  return r.status === 204 ? null : r.json().catch(() => null);
}
const wlKey = (t, id) => t + ':' + id;
async function syncTrakt(u) {
  const tk = u.trakt; if (!tk || !tk.token) return;
  const o = tk.opts || {};
  if (o.watchlist !== false) {
    const [mv, sh] = await Promise.all([traktCall(u, 'GET', '/sync/watchlist/movies'), traktCall(u, 'GET', '/sync/watchlist/shows')]);
    const T = new Map();
    for (const x of mv || []) { const m = x.movie || {}, id = +(m.ids || {}).tmdb; if (id) T.set(wlKey('movie', id), { type: 'movie', id, title: m.title || '', year: String(m.year || '') }); }
    for (const x of sh || []) { const m = x.show || {}, id = +(m.ids || {}).tmdb; if (id) T.set(wlKey('tv', id), { type: 'tv', id, title: m.title || '', year: String(m.year || '') }); }
    const mine = () => (db.watchlist || []).filter(w => w.uid === u.id), L = new Map(mine().map(w => [wlKey(w.type, w.id), w])), S = new Set(tk.seen || []);
    const first = !tk.seen;   // the first time, nothing is removed anywhere: the two lists are joined
    const addHere = [...T.keys()].filter(k => !L.has(k) && (first || !S.has(k)));
    const dropHere = first ? [] : [...L.keys()].filter(k => S.has(k) && !T.has(k));
    const addThere = [...L.keys()].filter(k => !T.has(k) && (first || !S.has(k)));
    const dropThere = first ? [] : [...T.keys()].filter(k => S.has(k) && !L.has(k));
    for (const k of addHere) { const x = T.get(k); await botApi(u, 'POST', '/api/watchlist', { type: x.type, id: x.id, title: x.title, year: x.year }).catch(() => {}); }
    if (dropHere.length) { const d = new Set(dropHere); db.watchlist = (db.watchlist || []).filter(w => !(w.uid === u.id && d.has(wlKey(w.type, w.id)))); }
    const body = ks => ({ movies: ks.filter(k => k.startsWith('movie:')).map(k => ({ ids: { tmdb: +k.split(':')[1] } })), shows: ks.filter(k => k.startsWith('tv:')).map(k => ({ ids: { tmdb: +k.split(':')[1] } })) });
    if (addThere.length) await traktCall(u, 'POST', '/sync/watchlist', body(addThere));
    if (dropThere.length) await traktCall(u, 'POST', '/sync/watchlist/remove', body(dropThere));
    tk.seen = mine().map(w => wlKey(w.type, w.id));
    tk.counts = { added: addHere.length, removed: dropHere.length, sent: addThere.length, unsent: dropThere.length };
  }
  // What they finished in Plex (Tautulli's history) goes to their Trakt history.
  if (o.history !== false && tautOf()) {
    const s = tautOf(), id = await tautUserId(s, u).catch(() => null);
    if (id) {
      const since = tk.histAt || Date.now() - 864e5, d = await tautCmd(s, 'get_history', `&user_id=${encodeURIComponent(id)}&length=200&after=${new Date(since - 864e5).toISOString().slice(0, 10)}`);
      const rows = ((d && d.data) || []).filter(x => (+x.watched_status === 1 || +x.percent_complete >= 85) && (+x.stopped || +x.date) * 1000 > since);
      const movies = [], episodes = [];
      for (const x of rows.slice(0, 100)) {
        const md = await tautCmd(s, 'get_metadata', '&rating_key=' + encodeURIComponent(x.rating_key)).catch(() => null), g = ((md && md.guids) || []).map(String);
        const pick = pre => { const v = g.find(z => z.startsWith(pre + '://')); return v ? v.slice(pre.length + 3) : ''; };
        const ids = { ...(pick('tmdb') ? { tmdb: +pick('tmdb') } : {}), ...(pick('imdb') ? { imdb: pick('imdb') } : {}), ...(pick('tvdb') ? { tvdb: +pick('tvdb') } : {}) };
        if (!Object.keys(ids).length) continue;
        const at = new Date((+x.stopped || +x.date) * 1000).toISOString();
        (x.media_type === 'episode' ? episodes : x.media_type === 'movie' ? movies : []).push({ watched_at: at, ids });
      }
      if (movies.length || episodes.length) await traktCall(u, 'POST', '/sync/history', { movies, episodes });
      tk.histAt = Date.now(); tk.histSent = (tk.histSent || 0) + movies.length + episodes.length;
    }
  }
  tk.last = Date.now(); tk.error = ''; save();
}
// ---------- Refract: each person's own tracker (lib/refract.js). Their history comes in (as watched), and what they
// finish in Plex (Tautulli), Jellyfin or Emby since the last look goes to it. Once a day with the other syncs.
const tmdbOfGuids = g => { const v = (g || []).map(x => String(x.id || x)).find(x => x.startsWith('tmdb://')); return v ? +v.slice(7) : 0; };
/** What a person finished since [since]: { type: 'movie', tmdb, at } / { type: 'episode', show, season, number, at }. */
async function recentPlays(u, since) {
  const out = [], names = [u.name, u.plex && u.plex.name, u.plexName].filter(Boolean).map(x => String(x).trim().toLowerCase());
  const tt = tautOf();
  if (tt) { try { const id = await tautUserId(tt, u); if (id) {
    const d = await tautCmd(tt, 'get_history', `&user_id=${encodeURIComponent(id)}&length=200&after=${new Date(since - 864e5).toISOString().slice(0, 10)}`);
    const shows = new Map();
    for (const x of ((d && d.data) || []).filter(y => (+y.watched_status === 1 || +y.percent_complete >= 85) && (+y.stopped || +y.date) * 1000 > since).slice(0, 150)) {
      const at = (+x.stopped || +x.date) * 1000;
      if (x.media_type === 'movie') { const md = await tautCmd(tt, 'get_metadata', '&rating_key=' + encodeURIComponent(x.rating_key)).catch(() => null), t = tmdbOfGuids(md && md.guids); if (t) out.push({ type: 'movie', tmdb: t, at }); }
      else if (x.media_type === 'episode') {
        const gk = String(x.grandparent_rating_key || ''); if (!shows.has(gk)) { const md = await tautCmd(tt, 'get_metadata', '&rating_key=' + encodeURIComponent(gk)).catch(() => null); shows.set(gk, tmdbOfGuids(md && md.guids)); }
        if (shows.get(gk) && +x.media_index > 0) out.push({ type: 'episode', show: shows.get(gk), season: +x.parent_media_index || 0, number: +x.media_index, at });
      }
    }
  } } catch {} }
  for (const sv of db.services.filter(isJF)) { try {
    const ju = ((await (await jfGet(sv, '/Users')).json()) || []).find(x => names.includes(String(x.Name || '').trim().toLowerCase())); if (!ju) continue;
    const l = ((await (await jfGet(sv, `/Users/${ju.Id}/Items?Filters=IsPlayed&SortBy=DatePlayed&SortOrder=Descending&Recursive=true&IncludeItemTypes=Movie,Episode&Fields=ProviderIds&Limit=150`)).json()).Items || [])
      .filter(x => Date.parse((x.UserData || {}).LastPlayedDate || '') > since);
    const sids = [...new Set(l.filter(x => x.Type === 'Episode' && x.SeriesId).map(x => x.SeriesId))];
    const sm = sids.length ? new Map((((await (await jfGet(sv, `/Items?Ids=${sids.join(',')}&Fields=ProviderIds`)).json()).Items) || []).map(x => [x.Id, +((x.ProviderIds || {}).Tmdb || 0)])) : new Map();
    for (const x of l) { const at = Date.parse(x.UserData.LastPlayedDate);
      if (x.Type === 'Movie') { const t = +((x.ProviderIds || {}).Tmdb || 0); if (t) out.push({ type: 'movie', tmdb: t, at }); }
      else if (sm.get(x.SeriesId) && +x.IndexNumber > 0) out.push({ type: 'episode', show: sm.get(x.SeriesId), season: +x.ParentIndexNumber || 0, number: +x.IndexNumber, at }); }
  } catch {} }
  return out;
}
/** One title played in the app's player, as a play (Plex or Jellyfin/Emby key → TMDB numbers). */
async function playOf(sv, key) {
  if (sv.type === 'plex') {
    const md = (((await plexGet(sv, `/library/metadata/${encodeURIComponent(key)}?includeGuids=1`)).MediaContainer || {}).Metadata || [])[0]; if (!md) return null;
    if (md.type === 'movie') { const t = tmdbOfGuids(md.Guid); return t ? { type: 'movie', tmdb: t, at: Date.now() } : null; }
    if (md.type !== 'episode' || !md.grandparentRatingKey) return null;
    const sh = (((await plexGet(sv, `/library/metadata/${encodeURIComponent(md.grandparentRatingKey)}?includeGuids=1`)).MediaContainer || {}).Metadata || [])[0], t = tmdbOfGuids(sh && sh.Guid);
    return t && +md.index > 0 ? { type: 'episode', show: t, season: +md.parentIndex || 0, number: +md.index, at: Date.now() } : null;
  }
  const it = (((await (await jfGet(sv, `/Items?Ids=${encodeURIComponent(key)}&Fields=ProviderIds`)).json()).Items) || [])[0]; if (!it) return null;
  if (it.Type === 'Movie') { const t = +((it.ProviderIds || {}).Tmdb || 0); return t ? { type: 'movie', tmdb: t, at: Date.now() } : null; }
  const sh = it.SeriesId ? (((await (await jfGet(sv, `/Items?Ids=${it.SeriesId}&Fields=ProviderIds`)).json()).Items) || [])[0] : null, t = +(((sh || {}).ProviderIds || {}).Tmdb || 0);
  return t && +it.IndexNumber > 0 ? { type: 'episode', show: t, season: +it.ParentIndexNumber || 0, number: +it.IndexNumber, at: Date.now() } : null;
}
// The same play seen twice (the app's player, then Tautulli's history of that stream): sent once. A movie watched
// again later is a new play.
async function refractSend(u, c, p) {
  const rf = u.refract, k = p.type === 'movie' ? 'm' + p.tmdb : `e${p.show}.${p.season}.${p.number}`, r = rf.recent || (rf.recent = {});
  if (r[k] && Math.abs(r[k] - p.at) < 12 * 3600e3) return false;
  const ok = await c.send(p, u.id); if (ok) { r[k] = p.at; rf.sent = (rf.sent || 0) + 1; }
  for (const [x, t] of Object.entries(r)) if (Date.now() - t > 30 * 864e5) delete r[x];
  return ok;
}
async function syncRefract(u) {
  const rf = u.refract; if (!rf || !rf.key) return;
  const c = REFRACT.create(rf.key), o = rf.opts || {};
  if (o.history !== false) {
    const got = await c.history(), seen = u.seen || (u.seen = {}), now = Date.now(); let added = 0;
    for (const k of got) if (!seen[k]) { seen[k] = now; added++; }
    rf.got = got.size; if (added) { seenCache.delete(u.id); if (mon.forYou) delete mon.forYou[u.id]; }
  }
  if (o.send !== false) {
    const since = rf.sentAt || Date.now() - 864e5, plays = await recentPlays(u, since); let n = 0;
    for (const p of plays.slice(0, 150)) { try { if (await refractSend(u, c, p)) n++; } catch (e) { if (/key|slow down/.test(e.message)) throw e; } }
    rf.sentAt = Date.now();
  }
  rf.last = Date.now(); rf.error = ''; save();
}
// Letterboxd has no open API: its public watchlist pages are read, and each film's page says its TMDB number.
async function syncLetterboxd(u) {
  const lb = u.letterboxd; if (!lb || !lb.user) return;
  const get = async pth => { const r = await fetch(LBX() + pth, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0 GoatMediaStackarr', Accept: 'text/html' } }); if (!r.ok) throw new Error(r.status === 404 ? 'No Letterboxd member by that name' : 'Letterboxd answered ' + r.status); return r.text(); };
  const slugs = [];
  for (let pg = 1; pg <= 20; pg++) {
    const h = await get(`/${encodeURIComponent(lb.user)}/watchlist/page/${pg}/`);
    const found = [...new Set([...h.matchAll(/data-(?:film-slug|item-slug)="([\w-]+)"|data-target-link="\/film\/([\w-]+)\/"/g)].map(m => m[1] || m[2]))];
    slugs.push(...found); if (!found.length || !/class="next"/.test(h)) break;
  }
  const cache = db.settings.lbTmdb = db.settings.lbTmdb || {}, have = new Set((db.watchlist || []).filter(w => w.uid === u.id).map(w => wlKey(w.type, w.id)));
  const done = new Set(lb.done || []); let added = 0;
  for (const sl of slugs.slice(0, 300)) {
    if (done.has(sl)) continue;
    if (!cache[sl]) { const h = await get(`/film/${sl}/`).catch(() => ''); const m = /data-tmdb-id="(\d+)"/.exec(h), t = /data-tmdb-type="(\w+)"/.exec(h); if (!m) continue;
      cache[sl] = { id: +m[1], type: t && t[1] === 'tv' ? 'tv' : 'movie', title: ((/<meta property="og:title" content="([^"]+)"/.exec(h) || [])[1] || sl).replace(/&amp;/g, '&').replace(/&#039;/g, "'").replace(/ \((\d{4})\)$/, ''), year: ((/<meta property="og:title" content="[^"]*\((\d{4})\)"/.exec(h) || [])[1] || '') }; }
    const c = cache[sl]; done.add(sl);
    if (!have.has(wlKey(c.type, c.id))) { await botApi(u, 'POST', '/api/watchlist', { type: c.type, id: c.id, title: c.title, year: c.year }).catch(() => {}); added++; }
  }
  const keys = Object.keys(cache); if (keys.length > 5000) for (const k of keys.slice(0, keys.length - 5000)) delete cache[k];
  lb.done = [...done].slice(-2000); lb.last = Date.now(); lb.count = slugs.length; lb.added = (lb.added || 0) + added; lb.error = ''; save();
}
let syncBusy = false;
async function syncAll(only) {
  if (!only) { if (syncBusy) return; syncBusy = true; }
  try {
    for (const u of only ? [only] : db.users) {
      if (u.trakt && u.trakt.token) await syncTrakt(u).catch(e => { u.trakt.error = e.message; save(); });
      if (u.letterboxd && u.letterboxd.user) await syncLetterboxd(u).catch(e => { u.letterboxd.error = e.message; save(); });
      if (u.refract && u.refract.key) await syncRefract(u).catch(e => { u.refract.error = e.message; save(); });
      if (u.anilist && u.anilist.token) await syncAniList(u).catch(e => { u.anilist.error = e.message; save(); });
    }
  } finally { if (!only) syncBusy = false; }
}
// Membarr keeps who it invited: their Discord id and the email it invited to Plex. A profile with that email (made the
// first time they sign in to GoatMediaStackarr with Plex) is theirs, so their Discord links by itself.
function membarrProfile(discordId) {
  let email = '';
  try {
    const f = process.env.MEMBARR_DB || path.join(GOAT_CONFIG, 'membarr', 'app.db'); if (!fs.existsSync(f)) return null;
    const { DatabaseSync } = require('node:sqlite'), d = new DatabaseSync(f, { readOnly: true });
    try { email = String((d.prepare('SELECT email FROM clients WHERE discord_username = ?').get(String(discordId)) || {}).email || '').trim().toLowerCase(); } finally { d.close(); }
  } catch { return null; }
  if (!email) return null;
  const l = db.users.filter(u => u.role === 'user' && !u.kids && String(u.email || '').trim().toLowerCase() === email);
  return l.length === 1 ? l[0] : null;   // two profiles with one email: not guessed
}
// /status in the chats, and the server-status channel: is the media server up, how many watch now.
function serverStatusText() {
  const ms = db.services.filter(isMS), up = ms.filter(s => !health[s.id] || health[s.id].ok), down = ms.filter(s => health[s.id] && !health[s.id].ok);
  const watching = Object.keys(playState).length;
  if (!ms.length) return 'No media server is set up yet.';
  return (down.length ? `⚠️ Down right now: ${down.map(s => s.name).join(', ')}. We are on it.` : `✅ ${up.map(s => s.name).join(', ')} ${up.length > 1 ? 'are' : 'is'} up.`)
    + (watching ? ` ${watching} watching now.` : '');
}
// The Discord server set-up: which channels are ours, and what is posted to them.
const dcServer = () => db.settings.discordServer || {};
const dcOn = k => { const c = dcServer(); return !!(c.guild && (c.channels || {})[k] && c[k] !== false && (db.settings.bots || {}).discord); };
async function dcPost(k, text, embeds, pic) { if (!dcOn(k)) return; try { await bots.post(dcServer().channels[k], text, embeds, pic); } catch (e) { console.log('[bots] Discord post: ' + e.message); } }
function dcWelcome() {
  const site = baseUrl(), seerr = String(((db.settings || {}).outside || {}).seerr || '');
  return ['**Welcome!** This server goes with our Plex.', '',
    '**Getting in**: once you have the member role, the invite bot sends you a private message asking for the email of your Plex account, and Plex sends you an invite. Accept it in the Plex app or at plex.tv.', '',
    '**Asking for a movie or show**: type `/request` and its name (in #requests or in a private message to this bot), then press the one you mean. You get a message when it is ready to watch. `/requests` shows yours.',
    '**Something does not play right**: type `/report`, the title, and pick what is wrong. You hear when it is fixed. `/reports` shows yours.',
    '**Is the server down?** Look in #server-status, or type `/status`.',
    '**New arrivals** are posted in #new-on-plex.',
    site ? `\n**Website**: ${site} (sign in with your Plex account).` : '', seerr ? `**Requests website**: ${seerr}` : ''].filter(x => x !== '').join('\n');
}
const chatCodes = new Map();
const bots = BOTS.create({ cfg: () => db.settings.bots || {}, log: t => console.log('[bots] ' + t), api: botApi,
  userFor: (k, id) => db.users.find(u => u.chats && u.chats[k] === String(id)) || null,
  autoLink: async (k, id) => { const u = k === 'discord' ? membarrProfile(id) : null; if (!u) return null;
    for (const x of db.users) if (x.chats && x.chats[k] === String(id)) delete x.chats[k];
    u.chats = { ...(u.chats || {}), [k]: String(id) }; save(); audit(u.name, 'Linked Discord by itself', 'from Membarr\'s list'); return u; },
  status: () => serverStatusText(),
  link: async (k, id, code, name) => {
    const c = chatCodes.get(String(code).toUpperCase()); if (!c || c.exp < Date.now()) return null;
    chatCodes.delete(String(code).toUpperCase()); const u = userOf(c.uid); if (!u) return null;
    for (const x of db.users) if (x.chats && x.chats[k] === String(id)) delete x.chats[k];
    u.chats = { ...(u.chats || {}), [k]: String(id) }; save(); audit(u.name, 'Linked a chat', `${k}${name ? ' (' + cut(name, 40) + ')' : ''}`); return u;
  } });
globalThis.__bots = bots; if (!DEMO) bots.sync();
if (!DEMO) { const sf = () => seerrFolderFix().catch(() => {}); setTimeout(sf, +process.env.SEERR_DIR_MS || 90000).unref(); setInterval(sf, 6 * 3600e3).unref(); }
setInterval(() => { for (const k in fails) if (Date.now() - fails[k].t > 600000) delete fails[k]; }, 600000).unref();
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { console.log('GoatMediaStackarr stopping'); process.exit(0); });
setTimeout(() => monitor().catch(() => {}), Math.min(3000, MON_MS));
setTimeout(() => wpSync(), +process.env.WP_DELAY_MS || 20000).unref();
setInterval(() => wpSync(), 6 * 3600e3).unref();
setInterval(() => { try { binSweep(); } catch {} }, 3600e3).unref();
setInterval(() => { quietFlush().catch(() => {}); }, 60000).unref();
setInterval(() => { upgradeTick().catch(() => {}); }, 6 * 3600e3).unref();
setTimeout(() => { try { binSweep(); } catch {} }, 5000).unref();
setInterval(() => { if (saveFail) save(); }, 60000).unref();
// Discover's lists are fetched ahead of time (soon after starting, then every 3 hours), so opening them never waits on the sites.
setTimeout(() => lists.warm().catch(() => {}), 90000).unref();
// The libraries are read once soon after starting, so the first visit to Library does not wait either.
setTimeout(() => { libIndex().catch(() => {}); }, 60000).unref();
setInterval(() => lists.warm().catch(() => {}), 3 * 3600e3).unref();
setInterval(() => { if (!DEMO && wpMode() === 'library' && db.services.some(x => ['sonarr', 'radarr'].includes(x.type)) && !wpList().some(f => LIBWP.test(f)) && Date.now() - wpState.at > 12e4) wpSync(); }, 6e4).unref();   // until the first pictures are saved, try again every couple of minutes
// Plex access by profile: every 10 minutes (and 90 seconds after start), when it is turned on.
const PA_MS = +process.env.PLEXACCESS_MS || 600000;
setTimeout(function paLoop() { if (paCfg().on) plexAccessRun().catch(e => console.log('[plexaccess] ' + e.message)); setTimeout(paLoop, PA_MS).unref(); }, Math.min(PA_MS, 90000)).unref();
// The Discord server's rhythm (welcome messages, the weekly digest): every 10 minutes.
const DCR_MS = +process.env.DISCORD_RHYTHM_MS || 600000;
setTimeout(function dcLoop() { dcRhythm().catch(e => console.log('[bots] ' + e.message)); setTimeout(dcLoop, DCR_MS).unref(); }, Math.min(DCR_MS, 120000)).unref();
