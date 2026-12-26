#!/usr/bin/env node
// App packs: in the published (lean) image the optional apps are not inside the image. Each is its own small image
// next to it in the registry (scripts/packs.sh), and a container downloads only the packs of the apps switched on,
// into /config/.packs/<app>/<id>, and links its folders to /opt/<folder>. A pack is downloaded again only when that
// app has a new version, so an update is small, and an app that is off is never downloaded or updated.
//
// Every layer is checked against the sha256 the image was built with before it is unpacked. If a new version cannot
// be downloaded (no internet), the version already here is used, so the app still starts.
//
//   node packs.js ensure [app ...]   (no apps: every pack whose app is switched on, from GOAT_ENGINES)
//   node packs.js list
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawnSync } = require('child_process');

const LIST = process.env.GOAT_PACKS_FILE || '/opt/goat/packs.json';
const HOME = process.env.GOAT_PACKS_DIR || '/config/.packs';
const OPT = process.env.GOAT_OPT_DIR || '/opt';
// Apps that write next to their own code: their pack belongs to the user the apps run as.
const WRITES = { bazarr: true, seerr: true };
// The engines (GOAT_ENGINES names) each pack serves.
const SERVES = { rutorrent: ['rutorrent', 'rutorrent-web'], deluge: ['deluge', 'deluge-web'] };

const log = m => console.log(`[goat] ${m}`);
const read = () => { try { return JSON.parse(fs.readFileSync(LIST, 'utf8')); } catch { return {}; } };
const idOf = p => crypto.createHash('sha256').update((p.layers || []).map(l => l.digest).join(',')).digest('hex').slice(0, 16);

/** The packs to have here: those of the apps switched on. */
function wanted(list, engines) {
  const on = String(engines || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  return Object.keys(list.apps || {}).filter(a => (SERVES[a] || [a]).some(e => on.includes(e)));
}

// ---------- the registry: anonymous pull, the way Docker does it ----------
const tokens = {};
async function token(reg, repo, www) {
  const k = reg + '/' + repo; if (tokens[k]) return tokens[k];
  const m = /^Bearer\s+(.*)$/i.exec(www || ''); if (!m) return '';
  const p = {}; for (const [, k2, v] of m[1].matchAll(/(\w+)="([^"]*)"/g)) p[k2] = v;
  if (!p.realm) return '';
  const u = new URL(p.realm); if (p.service) u.searchParams.set('service', p.service);
  u.searchParams.set('scope', p.scope || `repository:${repo}:pull`);
  const r = await fetch(u, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`the registry would not hand out a download pass (${r.status})`);
  const d = await r.json(); return (tokens[k] = d.token || d.access_token || '');
}
async function blob(base, repo, digest, file, size, name) {
  const url = `${base}/v2/${repo}/blobs/${digest}`;
  let r = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (r.status === 401) {
    const t = await token(base, repo, r.headers.get('www-authenticate'));
    r = await fetch(url, { headers: t ? { Authorization: 'Bearer ' + t } : {}, signal: AbortSignal.timeout(60000) });
  }
  if (!r.ok || !r.body) throw new Error(`download refused (${r.status})`);
  const h = crypto.createHash('sha256'), out = fs.createWriteStream(file);
  let got = 0, shown = 0, last = Date.now();
  const reader = r.body.getReader();
  try {
    for (;;) {
      // A stalled download is given up after a minute instead of hanging the start.
      const { done, value } = await Promise.race([reader.read(), new Promise((_, no) => setTimeout(() => no(new Error('the download stalled')), 60000))]);
      if (done) break;
      h.update(value); got += value.length;
      if (!out.write(value)) await new Promise(ok => out.once('drain', ok));
      const pc = size ? Math.floor(got * 100 / size) : 0;
      if (size && pc >= shown + 25 && Date.now() - last > 2000) { shown = pc - pc % 25; last = Date.now(); log(`${name}: ${shown}% of ${Math.round(size / 1048576)} MB`); }
    }
  } finally { await new Promise(ok => out.end(ok)); }
  const sum = 'sha256:' + h.digest('hex');
  if (sum !== digest) throw new Error('the download did not match what the image was built with');
  return got;
}

function linkAll(app, dir) {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith('.') || d.name === 'goat') continue;
    const to = path.join(OPT, d.name);
    try { const st = fs.lstatSync(to); if (st.isSymbolicLink() || st.isFile()) fs.unlinkSync(to); else if (st.isDirectory()) fs.rmSync(to, { recursive: true, force: true }); } catch {}
    fs.symlinkSync(path.join(dir, d.name), to);
  }
}
// The /opt links that point into a pack being removed.
function unlinkInto(dir) {
  try { for (const n of fs.readdirSync(OPT)) { const f = path.join(OPT, n); try { if (fs.lstatSync(f).isSymbolicLink() && fs.readlinkSync(f).startsWith(dir + path.sep)) fs.unlinkSync(f); } catch {} } } catch {}
}
const complete = d => fs.existsSync(path.join(d, '.done'));

// The version before the newest is kept, so an update that broke an app can be undone for that app alone (the Stack
// page: "Use the previous version"). .hold names the version to use instead of the newest; .current and .previous
// say which is which.
const note = (home, n) => { try { return fs.readFileSync(path.join(home, n), 'utf8').trim(); } catch { return ''; } };
const info = d => { try { return JSON.parse(fs.readFileSync(path.join(d, '.done'), 'utf8')); } catch { return null; } };
function state(app) {
  const home = path.join(HOME, app), cur = note(home, '.current'), prev = note(home, '.previous'), hold = note(home, '.hold').split(' ')[0];
  const v = id => id && complete(path.join(home, id)) ? (info(path.join(home, id)) || {}).version || '?' : '';
  return { app, current: v(cur), previous: v(prev), held: !!(hold && v(hold)), using: v(hold) || v(cur) };
}
function hold(app, on) {
  const home = path.join(HOME, app), prev = note(home, '.previous');
  if (!on) { fs.rmSync(path.join(home, '.hold'), { force: true }); return { ok: true }; }
  if (!prev || !complete(path.join(home, prev))) return { ok: false, error: 'There is no earlier version of this app here.' };
  // Until the app has a newer version than the one that broke: "<the one to use> <the one that broke>".
  fs.writeFileSync(path.join(home, '.hold'), prev + ' ' + note(home, '.current') + '\n'); return { ok: true };
}

async function ensure(app, list) {
  const p = (list.apps || {})[app]; if (!p) return { app, skipped: 'not a pack' };
  const id = idOf(p), home = path.join(HOME, app), dir = path.join(home, id);
  fs.mkdirSync(home, { recursive: true });
  const [held, broke] = note(home, '.hold').split(' ');
  if (held && broke === id && complete(path.join(home, held))) {
    log(`${app}: using the earlier version ${(info(path.join(home, held)) || {}).version || ''}, as asked (the Stack page undoes this).`);
    linkAll(app, path.join(home, held)); return { app, id: held, held: true };
  }
  if (held) fs.rmSync(path.join(home, '.hold'), { force: true });
  // The same version, made the same way, already here (under another name): used as it is.
  if (!complete(dir) && p.recipe) {
    const same = fs.readdirSync(home).find(n => { if (n.startsWith('.') || !complete(path.join(home, n))) return false;
      try { const d = JSON.parse(fs.readFileSync(path.join(home, n, '.done'), 'utf8')); return d.version === (p.version || '') && d.recipe === p.recipe; } catch { return false; } });
    if (same) { try { fs.renameSync(path.join(home, same), dir); } catch {} }
  }
  if (!complete(dir)) {
    const tmp = path.join(home, '.new-' + id);
    try {
      fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
      const mb = Math.round((p.layers || []).reduce((n, l) => n + (+l.size || 0), 0) / 1048576);
      log(`${app} ${p.version || ''}: downloading (${mb} MB), only this once for this version.`);
      const base = /^https?:\/\//.test(list.registry || '') ? list.registry.replace(/\/+$/, '') : 'https://' + (list.registry || 'ghcr.io');
      for (const [i, l] of (p.layers || []).entries()) {
        const f = path.join(home, `.layer-${id}-${i}`);
        try {
          await blob(base, list.repo, l.digest, f, +l.size || 0, app);
          const t = spawnSync('tar', ['-xzf', f, '-C', tmp, '--no-same-owner'], { stdio: 'inherit' });
          if (t.status !== 0) throw new Error('it could not be unpacked');
        } finally { fs.rmSync(f, { force: true }); }
      }
      fs.writeFileSync(path.join(tmp, '.done'), JSON.stringify({ app, version: p.version || '', recipe: p.recipe || '', at: new Date().toISOString() }));
      fs.rmSync(dir, { recursive: true, force: true }); fs.renameSync(tmp, dir);
    } catch (e) {
      fs.rmSync(tmp, { recursive: true, force: true });
      // No new version: the one already here, if there is one.
      const old = fs.readdirSync(home).filter(n => !n.startsWith('.') && complete(path.join(home, n)))
        .sort((a, b) => fs.statSync(path.join(home, b)).mtimeMs - fs.statSync(path.join(home, a)).mtimeMs)[0];
      if (old) { log(`${app}: the new version could not be downloaded (${e.message}); using the one already here.`); linkAll(app, path.join(home, old)); return { app, old: true }; }
      log(`${app}: could not be downloaded (${e.message}). It starts once it can be (the container tries again).`);
      return { app, error: e.message };
    }
  }
  if (WRITES[app] && process.getuid && process.getuid() === 0) {
    const u = +process.env.PUID || 99, g = +process.env.PGID || 100;
    spawnSync('chown', ['-R', `${u}:${g}`, dir]);
  }
  linkAll(app, dir);
  const was = note(home, '.current');
  if (was !== id) { if (was && complete(path.join(home, was))) fs.writeFileSync(path.join(home, '.previous'), was + '\n'); fs.writeFileSync(path.join(home, '.current'), id + '\n'); }
  // Older versions are no longer needed: only this one and the one before it are kept.
  const keep = new Set([id, note(home, '.previous'), '.current', '.previous', '.hold']);
  for (const n of fs.readdirSync(home)) if (!keep.has(n)) fs.rmSync(path.join(home, n), { recursive: true, force: true });
  return { app, id };
}

async function ensureAll(apps) {
  const list = read(); if (!list.apps || !Object.keys(list.apps).length) return [];
  const want = apps && apps.length ? apps : wanted(list, process.env.GOAT_ENGINES);
  // Packs of apps switched off are not kept.
  if (String(process.env.GOAT_ENGINES || '').trim()) try { for (const n of fs.readdirSync(HOME)) if (list.apps[n] && !want.includes(n) && !(apps && apps.length)) { unlinkInto(path.join(HOME, n)); fs.rmSync(path.join(HOME, n), { recursive: true, force: true }); log(`${n} is off: its download was removed.`); } } catch {}
  // Two at a time: quicker than one by one, kind to a slow line.
  const out = [], q = [...want];
  await Promise.all([0, 1].map(async () => { while (q.length) { const a = q.shift(); out.push(await ensure(a, list).catch(e => ({ app: a, error: e.message }))); } }));
  return out;
}

module.exports = { wanted, ensure, ensureAll, idOf, state, hold, HOME };

if (require.main === module) {
  const [cmd, ...apps] = process.argv.slice(2);
  if (cmd === 'ensure') ensureAll(apps).then(r => process.exit(r.some(x => x.error) && apps.length ? 1 : 0), e => { log('app packs: ' + e.message); process.exit(apps.length ? 1 : 0); });
  else if (cmd === 'list') { const l = read(); console.log(JSON.stringify({ packs: Object.keys(l.apps || {}), wanted: wanted(l, process.env.GOAT_ENGINES) })); }
  else { console.error('usage: packs.js ensure [app ...] | list'); process.exit(2); }
}
