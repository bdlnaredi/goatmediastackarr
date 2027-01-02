#!/usr/bin/env node
// The order the apps start in when the container starts (or restarts): the helpers the others need first, the main
// apps after them, and the apps that use the main apps last. Each app waits until every switched-on app in the
// steps before its own answers on its port, then starts. Nobody waits forever: after GOAT_START_WAIT seconds
// (180 by default) an app starts anyway and says which one it gave up on. Restarting one app later, once the
// container has been up a while, does not wait at all.
//
//   node start-order.js wait <app>     (engine.sh, just before the app starts)
'use strict';
const net = require('net'), fs = require('fs');

// Step by step. Apps in the same step start side by side.
const ORDER = [
  ['flaresolverr', 'byparr'],                                               // 1. get past Cloudflare for Prowlarr
  ['qbittorrent', 'rutorrent', 'deluge', 'transmission', 'sabnzbd', 'nzbget'], // 2. the download apps
  ['prowlarr'],                                                             // 3. indexers (uses 1, sends to 2)
  ['sonarr', 'radarr', 'lidarr'],                                           // 4. the main apps (use 2 and 3)
  ['plex', 'jellyfin', 'emby'],                                             // 5. the media servers
  ['bazarr', 'unpackerr', 'cross-seed', 'autobrr', 'tautulli', 'seerr', 'kometa', 'wizarr', 'membarr', 'tunarr', 'lingarr', 'suggestarr', 'posterr'], // 6. apps that use 4 and 5
];
// Where each one answers once it is ready (inside the container). rTorrent and Deluge: their downloaders, not their pages.
const PORT = {
  flaresolverr: 8191, byparr: 8192, qbittorrent: 8080, rutorrent: 5000, deluge: 58846, transmission: 9091, sabnzbd: 8085,
  nzbget: 6789, prowlarr: 9696, sonarr: 8989, radarr: 7878, lidarr: 8686, plex: 32400, jellyfin: 8096, emby: 8097,
};

const stepOf = app => ORDER.findIndex(s => s.includes(app));
// What each app is doing while the container starts, for the Stack page (one small file per app).
const DIR = process.env.GOAT_START_DIR || '/run/goat/start';
function mark(app, o) {
  try { fs.mkdirSync(DIR, { recursive: true }); const f = `${DIR}/${app}.json`; fs.writeFileSync(f + '.tmp', JSON.stringify({ ...o, at: Date.now() })); fs.renameSync(f + '.tmp', f); } catch {}
}
const list = s => String(s || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean);

// The apps this one waits for: switched on, not stopped by hand, in an earlier step, with a port to ask.
function before(app, { engines = [], stopped = [] } = {}) {
  const i = stepOf(app);
  if (i <= 0) return [];
  return ORDER.slice(0, i).flat().filter(a => engines.includes(a) && !stopped.includes(a) && PORT[a]);
}

const answers = port => new Promise(res => {
  const s = net.connect({ host: '127.0.0.1', port }, () => { s.destroy(); res(true); });
  s.on('error', () => res(false)); s.setTimeout(2000, () => { s.destroy(); res(false); });
});

// Seconds since the container started (process 1), or Infinity if that cannot be read.
function containerAge() {
  if (process.env.GOAT_TEST_AGE) return Number(process.env.GOAT_TEST_AGE);
  try {
    const up = parseFloat(fs.readFileSync('/proc/uptime', 'utf8'));
    const start = Number(fs.readFileSync('/proc/1/stat', 'utf8').replace(/^.*\)\s*/, '').split(' ')[19]) / 100;
    return Number.isFinite(up - start) ? up - start : Infinity;
  } catch { return Infinity; }
}

async function wait(app, { engines, stopped, limit = 180, check = answers, sleep = ms => new Promise(r => setTimeout(r, ms)), log = console.log, note = mark } = {}) {
  const want = before(app, { engines, stopped });
  if (!want.length) { note(app, { state: 'starting', step: stepOf(app) + 1 }); return { waited: [], late: [] }; }
  const step = stepOf(app) + 1, end = Date.now() + limit * 1000;
  log(`[goat] ${app} starts at step ${step} of ${ORDER.length}: waiting for ${want.join(', ')}.`);
  let left = want;
  while (left.length) {
    const ok = await Promise.all(left.map(a => check(PORT[a])));
    left = left.filter((_, i) => !ok[i]);
    if (!left.length) break;
    note(app, { state: 'waiting', step, waiting: left });
    if (Date.now() >= end) { log(`[goat] ${app} starts now; still not answering after ${limit}s: ${left.join(', ')}.`); note(app, { state: 'starting', step, late: left }); return { waited: want, late: left }; }
    await sleep(2000);
  }
  note(app, { state: 'starting', step });
  log(`[goat] ${app}: ${want.join(', ')} ready, starting.`);
  return { waited: want, late: [] };
}

module.exports = { ORDER, PORT, before, wait, stepOf, DIR, containerAge };

if (require.main === module && process.argv[2] === 'wait') {
  const app = String(process.argv[3] || '').toLowerCase();
  const limit = Math.max(0, Number(process.env.GOAT_START_WAIT ?? 180) || 0);
  // Only while the container is starting (its first 10 minutes): a later restart of one app starts straight away.
  if (!limit || containerAge() > 600) { if (stepOf(app) >= 0) mark(app, { state: 'starting', step: stepOf(app) + 1 }); process.exit(0); }
  let stopped = [];
  try { stopped = JSON.parse(fs.readFileSync(process.env.GOAT_STOPPED || '/run/goat/stopped.json', 'utf8')); } catch {}
  wait(app, { engines: list(process.env.GOAT_ENGINES), stopped, limit }).then(() => process.exit(0), () => process.exit(0));
}
