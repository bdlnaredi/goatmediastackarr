// Kometa's config.yml, made from simple choices: which Plex server, which ready-made collections and overlays (Kometa's
// own "defaults"), and the TMDB key Kometa needs. Written by GoatMediaStackarr; Kometa reads it (--read-only-config).
'use strict';

// Kometa's ready-made collection sets (https://kometa.wiki, Defaults). Some only make sense for movies or for shows.
const COLLECTIONS = {
  basic: ['New releases and recently added', 'both'],
  tmdb: ['Trending and popular on TMDB', 'both'],
  imdb: ['IMDb top and popular', 'both'],
  trakt: ['Trending on Trakt (needs Trakt in Kometa)', 'both'],
  streaming: ['By streaming service (Netflix, Disney+…)', 'both'],
  genre: ['By genre', 'both'],
  decade: ['By decade', 'movie'],
  franchise: ['Franchises (movies)', 'movie'],
  universe: ['Universes (Marvel, Star Wars…)', 'movie'],
  oscars: ['Oscar winners', 'movie'],
  seasonal: ['Seasonal (Christmas, Halloween…)', 'movie'],
  network: ['By TV network', 'show'],
};
const OVERLAYS = {
  resolution: ['4K, 1080p, HDR, Dolby Vision', 'both'],
  audio_codec: ['Audio (Atmos, DTS…)', 'both'],
  ratings: ['Ratings (IMDb, TMDB)', 'both'],
  streaming: ['Streaming service', 'both'],
  ribbon: ['Ribbons (IMDb Top 250, Oscars…)', 'movie'],
  status: ['Show status (returning, ended)', 'show'],
};
const q = v => JSON.stringify(String(v));   // YAML accepts JSON strings

/**
 * Kometa wants TMDB's short API Key (32 letters and digits). Settings → Lists also takes the long Read Access Token
 * (GoatMediaStackarr's own lists work with either), and that token carries the API Key inside it ("aud"), so it is
 * taken from there. Anything else that is not a key gives a clear message instead of TMDB's "Invalid API key".
 */
function v3Key(k) {
  k = String(k || '').trim();
  if (/^[0-9a-f]{32}$/i.test(k)) return k;
  if (/^eyJ/.test(k)) {
    try {
      const aud = JSON.parse(Buffer.from(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')).aud;
      if (/^[0-9a-f]{32}$/i.test(String(aud))) return String(aud);
    } catch {}
  }
  throw new Error('That TMDB key is not an API Key: in Settings, Lists, paste the short "API Key" from themoviedb.org, Settings, API (32 letters and digits)');
}

/** The config.yml text. [libs]: [{ name, type: 'movie'|'show' }] (Plex's libraries); [o]: the choices. */
function build({ plexUrl, plexToken, tmdbKey, libs, collections = [], overlays = [], language = 'en', region = 'IN' }) {
  if (!plexUrl || !plexToken) throw new Error('Kometa needs a Plex server');
  if (!tmdbKey) throw new Error('Kometa needs a TMDB API key: add one in Settings, Lists (the short "API Key", not the Read Access Token)');
  tmdbKey = v3Key(tmdbKey);
  const fit = (list, table, type) => list.filter(k => table[k] && (table[k][1] === 'both' || table[k][1] === type));
  const out = ['# Made by GoatMediaStackarr (Stack, Kometa). Changes here are replaced when you save there.', 'libraries:'];
  for (const l of libs.filter(x => x.type === 'movie' || x.type === 'show')) {
    const c = fit(collections, COLLECTIONS, l.type), ov = fit(overlays, OVERLAYS, l.type);
    if (!c.length && !ov.length) continue;
    out.push(`  ${q(l.name)}:`);
    if (c.length) { out.push('    collection_files:'); for (const k of c) out.push(`      - default: ${k}`); }
    // Ratings badges show Plex's critic and audience ratings, which Kometa first fills in (IMDb and TMDB): without that
    // and the two template variables the badge has nothing to show.
    if (ov.includes('ratings')) out.push('    operations:', '      mass_critic_rating_update: imdb', '      mass_audience_rating_update: tmdb');
    if (ov.length) {
      out.push('    overlay_files:');
      for (const k of ov) {
        out.push(`      - default: ${k}`);
        if (k === 'ratings') out.push('        template_variables:', '          rating1: critic', '          rating1_image: imdb', '          rating2: audience', '          rating2_image: tmdb', '          horizontal_position: right');
        // The streaming services of your country (Settings, Where to watch), not the US ones.
        if (k === 'streaming') out.push('        template_variables:', `          region: ${q(region)}`);
      }
      // Shows: the same quality and sound badges on each episode too (the show's poster gets them from its episodes).
      for (const k of ['resolution', 'audio_codec']) if (l.type === 'show' && ov.includes(k)) out.push(`      - default: ${k}`, '        template_variables:', '          builder_level: episode');
    }
  }
  if (out.length === 2) throw new Error('Pick at least one collection or overlay');
  out.push('settings:', '  cache: true', '  cache_expiration: 60', '  asset_directory: /config/kometa/assets', '  sync_mode: append',
    '  delete_below_minimum: true', '  show_unmanaged: false', '  show_missing: false', '  save_report: false', '  run_order:', '    - operations', '    - metadata', '    - collections', '    - overlays');
  out.push('plex:', `  url: ${q(plexUrl)}`, `  token: ${q(plexToken)}`, '  timeout: 60', '  db_cache:', '  clean_bundles: false', '  empty_trash: false', '  optimize: false');
  out.push('tmdb:', `  apikey: ${q(tmdbKey)}`, `  language: ${q(language)}`);
  return out.join('\n') + '\n';
}

module.exports = { build, v3Key, COLLECTIONS, OVERLAYS };
