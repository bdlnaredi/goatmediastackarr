'use strict';
// Ratio keeper: keeps every private tracker's ratio healthy.
//  - Counts what each tracker's torrents upload and download (from the torrent apps, every few minutes; a torrent
//    removed later still counts), on top of the numbers on the tracker's own profile page when they are entered.
//  - Says per tracker how it stands: good (download freely), watch (prefer freeleech, keep seeding) or danger
//    (freeleech only, keep seeding everything), with the "buffer": how much can still be downloaded before the
//    ratio falls under the tracker's minimum.
//  - Judges a search result: freeleech, how much it costs the ratio, whether many people want it (good to seed).
// The server uses these to set Prowlarr (freeleech only and priority per tracker) and to keep seeding torrents of
// trackers that need upload.

const GB = 1024 ** 3;

/** "tracker.example.cc" / "example.cc" → "example.cc" (the site's own name, for matching trackers and indexers). */
function siteOf(host) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  const parts = h.split('.'); if (parts.length <= 2) return h;
  const two = parts.slice(-2).join('.');
  // co.uk, com.br …: three parts.
  return /^(co|com|net|org|ac|gov)\.[a-z]{2}$/.test(two) ? parts.slice(-3).join('.') : two;
}

/**
 * Adds what each torrent uploaded and downloaded since it was last seen to its tracker.
 * st: { trk: { site: { up, down } }, seen: { hash: { u, d, s, t } } }; items: [{ hash, host, up, down }].
 * A torrent seen for the first time adds all it has moved (that was traffic on the tracker too). A counter that went
 * down (the torrent was added again) starts again from there.
 */
function accumulate(st, items, now = Date.now()) {
  st.trk = st.trk || {}; st.seen = st.seen || {};
  for (const x of items || []) {
    const site = siteOf(x.host); if (!site || !x.hash) continue;
    const up = Math.max(0, +x.up || 0), down = Math.max(0, +x.down || 0), p = st.seen[x.hash];
    const t = st.trk[site] || (st.trk[site] = { up: 0, down: 0 });
    const du = p && p.s === site ? (up >= p.u ? up - p.u : up) : up, dd = p && p.s === site ? (down >= p.d ? down - p.d : down) : down;
    t.up += du; t.down += dd; if (du || dd) t.at = now;
    st.seen[x.hash] = { u: up, d: down, s: site, t: now };
  }
  for (const [h, v] of Object.entries(st.seen)) if (now - v.t > 30 * 864e5) delete st.seen[h];
  return st;
}

/**
 * How a tracker stands. t: counted { up, down }; c: its settings { min, baseUp, baseDown } (the profile page's numbers
 * when entered: then the ratio is the site's own, otherwise what this server moved).
 */
function standing(t = {}, c = {}) {
  const min = +c.min > 0 ? +c.min : 1, base = +c.baseDown > 0 || +c.baseUp > 0;
  const up = (+c.baseUp || 0) + (+t.up || 0), down = (+c.baseDown || 0) + (+t.down || 0);
  const ratio = down > 0 ? up / down : null;
  // How much more can be downloaded (not freeleech) before the ratio is under the minimum.
  const buffer = Math.max(0, up / min - down);
  let status = 'good';
  if (down > 0) {
    if (ratio < min * 1.1 || buffer < 5 * GB) status = 'danger';
    else if (ratio < min * 1.5 && buffer < 100 * GB) status = 'watch';
  }
  const advice = { good: 'Download freely', watch: 'Prefer freeleech, and keep seeding', danger: 'Freeleech only, and keep seeding everything' }[status];
  return { fromSite: !!base, up, down, ratio, min, buffer, status, advice };
}

/**
 * A search result: { size, seeders, leechers, downloadVolumeFactor, uploadVolumeFactor, indexerFlags }, and its
 * tracker's standing (or null when the tracker is unknown, a public one say). → { verdict: good|ok|avoid, why: [..] }.
 */
function judge(r, st) {
  const flags = (r.indexerFlags || []).map(f => String(f).toLowerCase());
  const dvf = r.downloadVolumeFactor != null ? +r.downloadVolumeFactor : flags.includes('freeleech') ? 0 : flags.includes('halfleech') ? 0.5 : 1;
  const uvf = r.uploadVolumeFactor != null ? +r.uploadVolumeFactor : flags.includes('doubleupload') ? 2 : 1;
  const cost = (+r.size || 0) * dvf, why = [];
  const seeders = +r.seeders || 0, leechers = +r.leechers || 0, demand = leechers / (seeders + 1);
  if (dvf === 0) why.push('freeleech: costs no ratio'); else if (dvf < 1) why.push(`${Math.round((1 - dvf) * 100)}% off the download`);
  if (uvf > 1) why.push(`upload counts ×${uvf}`);
  if (leechers >= 5 && demand >= 0.5) why.push(`${leechers} downloading it: good to seed`);
  if (seeders === 0) return { verdict: 'avoid', why: ['nobody seeds it'], cost };
  if (!st) return { verdict: dvf === 0 ? 'good' : 'ok', why, cost };
  if (dvf === 0) return { verdict: 'good', why, cost };
  if (st.status === 'danger') return { verdict: 'avoid', why: [`${st.ratio != null ? 'ratio ' + st.ratio.toFixed(2) : 'ratio'} is near the minimum ${st.min}: freeleech only`, ...why], cost };
  if (cost > st.buffer) return { verdict: 'avoid', why: [`would take the ratio under ${st.min}`, ...why], cost };
  if (st.status === 'watch' && cost > st.buffer / 3) return { verdict: 'avoid', why: ['too big for the ratio left: wait for freeleech', ...why], cost };
  const good = uvf > 1 || demand >= 1 || (st.status === 'good' && dvf < 1);
  return { verdict: good ? 'good' : 'ok', why, cost };
}

/** Prowlarr priority for a tracker's standing (lower is picked first when results are otherwise equal). */
const PRIORITY = { good: 15, watch: 30, danger: 45 };

/** The Prowlarr indexer setting that limits a tracker to freeleech (its name differs per tracker definition). */
const freeleechField = fields => (fields || []).find(f => /free.?leech/i.test(f.name || '') && (f.type === 'checkbox' || typeof f.value === 'boolean'));

module.exports = { siteOf, accumulate, standing, judge, PRIORITY, freeleechField, GB };
