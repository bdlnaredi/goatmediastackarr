'use strict';
// Live TV: channel lists in the M3U format (free lists such as iptv-org's, or an IPTV provider's), read into channels
// for the app's player and given to Jellyfin as a tuner.

/** Channels in an M3U playlist: [{ id, name, logo, group, lang, url }]. */
function parseM3u(text, max = 5000) {
  const out = [], lines = String(text || '').split(/\r?\n/);
  let info = null;
  for (const raw of lines) {
    const l = raw.trim(); if (!l) continue;
    if (l.startsWith('#EXTINF')) {
      const attr = k => { const m = new RegExp(k + '="([^"]*)"', 'i').exec(l); return m ? m[1] : ''; };
      const comma = l.indexOf(',', l.lastIndexOf('"') > 0 ? l.lastIndexOf('"') : 0);
      info = { name: (comma >= 0 ? l.slice(comma + 1) : '').trim() || attr('tvg-name'), logo: attr('tvg-logo'), group: attr('group-title'), lang: attr('tvg-language'), tvg: attr('tvg-id') };
      continue;
    }
    if (l.startsWith('#')) continue;
    if (!/^(https?|rtmp|rtsp|udp):\/\//i.test(l)) { info = null; continue; }
    const c = info || { name: l.replace(/^.*\//, ''), logo: '', group: '', lang: '', tvg: '' };
    const id = require('crypto').createHash('sha1').update(l).digest('hex').slice(0, 12);
    out.push({ id, name: String(c.name).slice(0, 120), logo: /^https?:\/\//.test(c.logo) ? c.logo.slice(0, 500) : '', group: String(c.group || '').split(';')[0].slice(0, 60), lang: String(c.lang || '').slice(0, 60), tvg: String(c.tvg || '').slice(0, 120), url: l.slice(0, 2000) });
    info = null;
    if (out.length >= max) break;
  }
  return out;
}

/** Free lists to start from (github.com/iptv-org/iptv: publicly available channels, collected by volunteers). */
const SUGGESTED = [
  { name: 'India (all languages)', url: 'https://iptv-org.github.io/iptv/countries/in.m3u' },
  { name: 'Hindi', url: 'https://iptv-org.github.io/iptv/languages/hin.m3u' },
  { name: 'News', url: 'https://iptv-org.github.io/iptv/categories/news.m3u' },
  { name: 'Kids', url: 'https://iptv-org.github.io/iptv/categories/kids.m3u' },
];

module.exports = { parseM3u, SUGGESTED };
