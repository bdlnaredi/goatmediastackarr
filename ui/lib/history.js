'use strict';
// Bringing in what someone already watched elsewhere: Letterboxd's export (watched.csv or diary.csv), Netflix's
// viewing history (NetflixViewingHistory.csv) and Trakt (through the connected account). Each becomes titles with a
// year when known; matching them to TMDB numbers happens in the server (the library first, then Seerr's search).

/** A small CSV reader (quotes, commas and new lines inside quotes). */
function csv(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}

/** Which export this is, from its header line. */
function kindOf(rows) {
  const h = (rows[0] || []).map(x => x.trim().toLowerCase());
  if (h.includes('name') && h.includes('year') && h.some(x => x.includes('letterboxd'))) return 'letterboxd';
  if (h[0] === 'title' && h[1] === 'date') return 'netflix';
  return '';
}

/** The titles in an export: [{ title, year, type: 'movie'|'tv'|'', at }] (a show once, however many episodes). */
function parse(text) {
  const rows = csv(text), kind = kindOf(rows); if (!kind) return { kind: '', items: [] };
  const h = rows[0].map(x => x.trim().toLowerCase()), col = n => h.indexOf(n), out = new Map();
  for (const r of rows.slice(1)) {
    if (kind === 'letterboxd') {
      const title = (r[col('name')] || '').trim(), year = +(r[col('year')] || 0) || 0, at = Date.parse(r[col('watched date')] || r[col('date')] || '') || 0;
      if (title) out.set('m|' + title.toLowerCase() + '|' + year, { title, year, type: 'movie', at });
    } else {
      // Netflix: "Show: Season 1: Episode name" is the show; a title without a season or episode part is a movie
      // (or a one-off special). Dates are day/month/year or month/day/year depending on the country.
      const full = (r[0] || '').trim(); if (!full) continue;
      const parts = full.split(': '), tv = parts.length >= 2 && /^(season|series|part|volume|chapter|limited series|book)\b|^s\d+\b|episode/i.test(parts.slice(1).join(': '));
      const title = tv ? parts[0].trim() : full, at = Date.parse(r[1] || '') || 0;
      const k = (tv ? 't|' : 'm|') + title.toLowerCase();
      if (!out.has(k)) out.set(k, { title, year: 0, type: tv ? 'tv' : 'movie', at });
    }
  }
  return { kind, items: [...out.values()] };
}

/** A title made comparable: lower case, no punctuation or leading "the". */
const norm = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').replace(/^(the|a|an) /, '').trim();

/** Finds a title among the library's ({ title, year, tmdb, tv }): same name, and the year when both have one (±1). */
function matchLib(it, lib) {
  const n = norm(it.title);
  const l = lib.filter(x => norm(x.title) === n && (it.type ? (it.type === 'tv') === !!x.tv : true) && x.tmdb > 0);
  return l.find(x => !it.year || !x.year || Math.abs(+x.year - it.year) <= 1) || null;
}

module.exports = { csv, parse, kindOf, norm, matchLib };
