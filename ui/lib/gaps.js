'use strict';
// Missing episode finder: from Sonarr's episodes of a show, the ones that aired, are monitored and have no file,
// grouped by season and told apart:
//  - "gap": missing between episodes that are there (S02: 1–6 and 8 here, 7 missing),
//  - "unfinished": the season stops early (1–5 here, 6–10 missing),
//  - "none": nothing of that season is here yet.

const z = n => String(n).padStart(2, '0');

/** Ranges for display: [1,2,3,5] → "1–3, 5". */
function ranges(nums) {
  const l = [...new Set(nums)].sort((a, b) => a - b), out = [];
  for (let i = 0; i < l.length; i++) { let j = i; while (j + 1 < l.length && l[j + 1] === l[j] + 1) j++; out.push(i === j ? `${l[i]}` : `${l[i]}–${l[j]}`); i = j; }
  return out.join(', ');
}

/**
 * eps: Sonarr episodes of one show ({ id, seasonNumber, episodeNumber, hasFile, monitored, airDateUtc }).
 * → [{ season, kind, missing: [{ id, n }], have, aired, text }] for the seasons with something missing (specials left out).
 */
function seasons(eps, now = Date.now()) {
  const by = new Map();
  for (const e of eps || []) {
    if (!(e.seasonNumber > 0) || !e.monitored) continue;
    const aired = e.airDateUtc && Date.parse(e.airDateUtc) < now - 6 * 3600e3;   // a few hours after airing
    if (!aired && !e.hasFile) continue;
    if (!by.has(e.seasonNumber)) by.set(e.seasonNumber, []);
    by.get(e.seasonNumber).push(e);
  }
  const out = [];
  for (const [season, l] of [...by].sort((a, b) => a[0] - b[0])) {
    const missing = l.filter(e => !e.hasFile).sort((a, b) => a.episodeNumber - b.episodeNumber);
    if (!missing.length) continue;
    const have = l.filter(e => e.hasFile).map(e => e.episodeNumber), maxHave = have.length ? Math.max(...have) : 0;
    const kind = !have.length ? 'none' : missing.some(e => e.episodeNumber < maxHave) ? 'gap' : 'unfinished';
    out.push({ season, kind, have: have.length, aired: l.length, missing: missing.map(e => ({ id: e.id, n: e.episodeNumber })),
      text: `S${z(season)}: ${have.length ? ranges(have) + ' here, ' : ''}${ranges(missing.map(e => e.episodeNumber))} missing` });
  }
  return out;
}

module.exports = { seasons, ranges };
