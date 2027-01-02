'use strict';
// One place that knows where every engine lives inside the container.
// Ports are internal: everything except the UI (2806), Jellyfin (8096), Seerr (5055) and Plex (32400) listens on 127.0.0.1 only.

const CONFIG = process.env.GOAT_CONFIG_DIR || '/config';
// Media library and downloads are separate container folders by default (/media and /downloads).
// Both can be pointed inside one mapped folder instead (MEDIA_DIR=/data/media, DOWNLOADS_DIR=/data/downloads),
// which lets finished downloads be hardlinked into the library instead of copied.
const trim = p => String(p).replace(/\/+$/, '') || '/';
const MEDIA = trim(process.env.MEDIA_DIR || '/media');
const DOWNLOADS = trim(process.env.DOWNLOADS_DIR || '/downloads');

const ENGINES = {
  sonarr:      { name: 'Sonarr',      port: 8989, base: '/engines/sonarr',   kind: 'arr', api: 'v3' },
  radarr:      { name: 'Radarr',      port: 7878, base: '/engines/radarr',   kind: 'arr', api: 'v3' },
  lidarr:      { name: 'Lidarr',      port: 8686, base: '/engines/lidarr',   kind: 'arr', api: 'v1' },
  prowlarr:    { name: 'Prowlarr',    port: 9696, base: '/engines/prowlarr', kind: 'arr', api: 'v1' },
  bazarr:      { name: 'Bazarr',      port: 6767, base: '/engines/bazarr' },
  qbittorrent: { name: 'qBittorrent', port: 8080, base: '' },
  sabnzbd:     { name: 'SABnzbd',     port: 8085, base: '/engines/sabnzbd' },
  jellyfin:    { name: 'Jellyfin',    port: 8096, base: '' },
  seerr:       { name: 'Seerr',       port: 5055, base: '' },
  tautulli:    { name: 'Tautulli',    port: 8181, base: '/engines/tautulli' },
  // Off unless added to GOAT_ENGINES. Plex is free to use but not open source, so it is downloaded from
  // plex.tv on first start (like the official Plex image) instead of being shipped in this image.
  plex:        { name: 'Plex',        port: 32400, base: '' },
  // Off unless added to GOAT_ENGINES: gets past Cloudflare checks on indexer sites. Downloaded on first start
  // (it bundles its own Chromium), so it costs nothing for people who do not use it. x86 servers only.
  flaresolverr: { name: 'FlareSolverr', port: 8191, base: '' },
  // Off unless added to GOAT_ENGINES: more torrent apps next to qBittorrent. Each has its own web page on its own port.
  // ruTorrent is the page; rTorrent does the downloading (XML-RPC on 127.0.0.1:5000, only inside the container).
  rutorrent:   { name: 'ruTorrent',   port: 8090, base: '', rpc: 5000 },
  // Deluge's Web UI; its daemon (deluged) listens on 127.0.0.1:58846, only inside the container.
  deluge:      { name: 'Deluge',      port: 8112, base: '', daemon: 58846 },
  // Off unless added to GOAT_ENGINES: unpacks downloads that arrive as .rar/.zip/.7z archives so Sonarr, Radarr and
  // Lidarr can import them. No page of its own (the port is not used).
  unpackerr:   { name: 'Unpackerr',   port: 5656, base: '' },
  // Off unless added to GOAT_ENGINES. cross-seed: finds your torrents on your other trackers and seeds them there
  // too (no extra download). autobrr: grabs new releases from tracker IRC announce channels the moment they appear.
  'cross-seed': { name: 'cross-seed', port: 2468, base: '' },
  autobrr:     { name: 'autobrr',     port: 7474, base: '/engines/autobrr' },
  // Always there unless GOAT_FILEBROWSER=false: the media and downloads folders in the browser, for admins.
  filebrowser: { name: 'File Browser', port: 8095, base: '/engines/filebrowser' },
  // Off unless switched on. Transmission and NZBGet: another torrent app and another usenet app, next to qBittorrent
  // and SABnzbd (their pages open through GoatMediaStackarr, for admins).
  transmission: { name: 'Transmission', port: 9091, base: '/engines/transmission', peer: 50416 },
  nzbget:      { name: 'NZBGet',      port: 6789, base: '' },
  // Emby: a media server like Jellyfin (its own port, 8097, since Jellyfin has 8096). Free to use but not open
  // source, so like Plex it is downloaded from Emby's releases on first start instead of being in the image.
  emby:        { name: 'Emby',        port: 8097, base: '' },
  // Kometa: makes Plex collections (trending, award winners…) and poster overlays (4K, HDR) once a night. No page.
  kometa:      { name: 'Kometa',      port: 0, base: '' },
  // Byparr: gets past Cloudflare checks like FlareSolverr (same API), with a Firefox-based browser that works on
  // sites FlareSolverr fails on. Downloaded on first start.
  byparr:      { name: 'Byparr',      port: 8192, base: '' },
  // Wizarr: invite links that make someone a Plex, Jellyfin or Emby account and walk them through it (port 5690).
  wizarr:      { name: 'Wizarr',      port: 5690, base: '' },
  // Membarr: a Discord bot. Whoever gets the role you pick in your Discord server is asked for their email and
  // invited to Plex, and taken off again when the role goes. No page: set up on the Stack page.
  membarr:     { name: 'Membarr',     port: 0, base: '' },
  // Tunarr: your own TV channels made from your library, for Plex's and Jellyfin's Live TV (port 8000, which Plex
  // and Jellyfin are pointed at as a TV tuner).
  tunarr:      { name: 'Tunarr',      port: 8000, base: '' },
  // Lingarr: translates subtitles into the languages you pick when only another language has them (port 9876).
  lingarr:     { name: 'Lingarr',     port: 9876, base: '' },
  // SuggestArr: asks Seerr for films and shows like the ones your people finish watching (port 5010: its usual 5000
  // is rTorrent's inside the container).
  suggestarr:  { name: 'SuggestArr',  port: 5010, base: '' },
  // Posterr: a "now showing" poster screen (what plays, coming soon, new) for a spare TV or tablet (port 3000).
  posterr:     { name: 'Posterr',     port: 3000, base: '' },
};

// Tests run fake engines on spare ports: GOAT_PORT_SONARR=12345 and so on.
for (const [k, e] of Object.entries(ENGINES)) { const v = Number(process.env[`GOAT_PORT_${k.toUpperCase()}`]); if (v) e.port = v; }

// Folder layout.
const DIRS = {
  tv: `${MEDIA}/tv`,
  movies: `${MEDIA}/movies`,
  music: `${MEDIA}/music`,
  torrents: `${DOWNLOADS}/torrents`,
  usenet: `${DOWNLOADS}/usenet`,
  audiobooks: `${MEDIA}/audiobooks`,
  podcasts: `${MEDIA}/podcasts`,
};

const DEFAULT_ENGINES = 'sonarr,radarr,lidarr,prowlarr,bazarr,qbittorrent,sabnzbd,jellyfin,seerr';
const DEFAULT_VPN_APPS = 'qbittorrent,sabnzbd,prowlarr';

const list = (v, def) => String(v == null || v === '' ? def : v).split(',').map(s => s.trim().toLowerCase()).filter(s => ENGINES[s]);
// The apps that run. The template has a switch per app, GOAT_APP_<NAME> (GOAT_APP_SONARR, GOAT_APP_CROSS_SEED…) set
// to true or false. The older list, GOAT_ENGINES, still works: when it holds a list of your own (not empty, not the
// default one), it decides and the switches are left alone, so a template update cannot turn apps on or off by itself.
const switchName = key => 'GOAT_APP_' + key.toUpperCase().replace(/[^A-Z0-9]/g, '_');
const switchOf = (env, key) => { const v = String(env[switchName(key)] ?? '').trim().toLowerCase(); return /^(true|yes|on|1)$/.test(v) ? true : /^(false|no|off|0)$/.test(v) ? false : null; };
const ownList = (env = process.env) => { const l = list(env.GOAT_ENGINES, ''); return l.length > 0 && l.slice().sort().join() !== list(DEFAULT_ENGINES).sort().join(); };
// Demo mode (DEMO=true): only GoatMediaStackarr's own web page runs, with made-up shows, movies and downloads.
const demo = (env = process.env) => /^(1|true|yes|on)$/i.test(String(env.DEMO || '').trim());
const enabled = (env = process.env) => {
  if (demo(env)) return [];
  const base = list(env.GOAT_ENGINES, DEFAULT_ENGINES);
  if (ownList(env)) return Object.keys(ENGINES).filter(k => base.includes(k));
  return Object.keys(ENGINES).filter(k => { const s = switchOf(env, k); return s === null ? base.includes(k) : s; });
};
const vpnApps = (env = process.env) => {
  if (String(env.VPN_ENABLED).toLowerCase() !== 'true') return [];
  const l = list(env.VPN_APPS, DEFAULT_VPN_APPS);
  // FlareSolverr is the one that actually visits indexer sites for Prowlarr, so it follows Prowlarr onto the VPN.
  for (const k of ['flaresolverr', 'byparr']) if (l.includes('prowlarr') && !l.includes(k) && enabled(env).includes(k)) l.push(k);
  // ruTorrent, Deluge and Transmission download torrents too, so they follow qBittorrent onto the VPN; NZBGet follows SABnzbd.
  if (l.includes('sabnzbd') && !l.includes('nzbget') && enabled(env).includes('nzbget')) l.push('nzbget');
  if (l.includes('qbittorrent')) for (const k of ['rutorrent', 'deluge', 'transmission']) if (!l.includes(k) && enabled(env).includes(k)) l.push(k);
  return l;
};
// Seerr works with one media server. SEERR_MEDIA_SERVER picks it; otherwise Jellyfin if it runs, else Plex.
// A Plex server outside this container (PLEX_URL and PLEX_TOKEN), or null.
const externalPlex = (env = process.env) => {
  const u = String(env.PLEX_URL || '').trim(), token = String(env.PLEX_TOKEN || '').trim();
  if (!u || !token) return null;
  try {
    const x = new URL(u), ssl = x.protocol === 'https:';
    return { ip: x.hostname, port: Number(x.port) || (ssl ? 443 : 32400), useSsl: ssl, token, url: u.replace(/\/+$/, '') };
  } catch { return null; }
};
// The media server Seerr signs in through: a built-in one first, then a Plex server outside the container.
const seerrServer = (env = process.env, on = enabled(env)) => {
  const want = String(env.SEERR_MEDIA_SERVER || '').toLowerCase();
  if ((want === 'plex' || want === 'jellyfin') && on.includes(want)) return want;
  if (on.includes('jellyfin')) return 'jellyfin';
  if (on.includes('plex') || externalPlex(env)) return 'plex';
  return '';
};
const PLEX_PREFS = () => `${CONFIG}/plex/Library/Application Support/Plex Media Server/Preferences.xml`;
const url = key => `http://127.0.0.1:${ENGINES[key].port}${ENGINES[key].base}`;

module.exports = { demo, CONFIG, MEDIA, DOWNLOADS, ENGINES, DIRS, DEFAULT_ENGINES, DEFAULT_VPN_APPS, enabled, switchName, switchOf, ownList, vpnApps, url, list, seerrServer, externalPlex, PLEX_PREFS };

// `node engines.js enabled`: the apps that run, comma-separated, for the start-up script (init-goat.sh).
if (require.main === module && process.argv[2] === 'enabled') {
  if (ownList() && Object.keys(ENGINES).some(k => switchOf(process.env, k) !== null)) console.error('[goat] Apps to run (list) has a list of its own, so it decides which apps run and the App switches are not used. Empty it to use the switches.');
  console.log(enabled().filter(k => k !== 'filebrowser').join(','));
}
