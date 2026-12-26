#!/usr/bin/env node
'use strict';
// Runs once at every container start, as root, before any engine starts.
// Creates folders, makes the secret keys on the first start, and writes each engine's settings
// so they listen only inside the container and already know each other's keys.
// Settings a person changes later inside an engine are kept: only the keys GoatMediaStackarr manages are rewritten.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const E = require('./engines');

const key = () => crypto.randomBytes(16).toString('hex');
const password = () => crypto.randomBytes(18).toString('base64url');

// ---------- small file helpers ----------
const readText = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const writeText = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };

// Sets key=value inside [section] of an INI-style file, adding the section or key if missing.
function iniSet(text, section, k, v, sep = '=') {
  const lines = (text || '').split('\n');
  const head = `[${section}]`;
  let start = lines.findIndex(l => l.trim() === head);
  if (start === -1) {
    if (lines.length && lines[lines.length - 1].trim() !== '') lines.push('');
    lines.push(head, `${k}${sep}${v}`);
    return lines.join('\n') + (lines[lines.length - 1] === '' ? '' : '\n');
  }
  let end = lines.findIndex((l, i) => i > start && /^\s*\[[^\]]+\]\s*$/.test(l));
  if (end === -1) end = lines.length;
  const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^\\s*${esc}\\s*${sep.trim() || '='}`);
  for (let i = start + 1; i < end; i++) if (re.test(lines[i])) { lines[i] = `${k}${sep}${v}`; return lines.join('\n'); }
  let at = end; while (at > start + 1 && lines[at - 1].trim() === '') at--;
  lines.splice(at, 0, `${k}${sep}${v}`);
  return lines.join('\n');
}

// Sets <Tag>value</Tag> inside the *arr config.xml.
function xmlSet(text, tag, v) {
  const s = text && text.includes('<Config>') ? text : '<Config>\n</Config>\n';
  const re = new RegExp(`<${tag}>[\\s\\S]*?</${tag}>`);
  const val = String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return re.test(s) ? s.replace(re, `<${tag}>${val}</${tag}>`) : s.replace('</Config>', `  <${tag}>${val}</${tag}>\n</Config>`);
}
const xmlGet = (text, tag) => { const m = (text || '').match(new RegExp(`<${tag}>([^<]*)</${tag}>`)); return m ? m[1] : ''; };

// qBittorrent stores the web password as PBKDF2-SHA512 with 100000 rounds.
function qbitHash(pw, salt = crypto.randomBytes(16)) {
  const h = crypto.pbkdf2Sync(pw, salt, 100000, 64, 'sha512');
  return `@ByteArray(${salt.toString('base64')}:${h.toString('base64')})`;
}

// ---------- secrets ----------
// on: the apps that run (GOAT_ENGINES). A login is made only for an app that runs; one made before stays (the app
// keeps it in its own settings, so turning it off and on again needs the same one).
function loadSecrets(file, on = null) {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const runs = k => !on || on.includes(k);
  const want = {
    sonarr: key, radarr: key, lidarr: key, prowlarr: key, bazarr: key, tautulli: key, tautulliPass: password,
    sabnzbd: key, sabnzbdNzb: key, qbitUser: () => 'goat', qbitPass: password,
    ...(runs('jellyfin') ? { jellyfinUser: () => 'goat-admin', jellyfinPass: password } : {}),
    ...(runs('rutorrent') ? { rutorrentUser: () => 'goat', rutorrentPass: password } : {}),
    ...(runs('deluge') ? { delugePass: password } : {}),
    ...(runs('emby') ? { embyUser: () => 'goat-admin', embyPass: password } : {}),
    // Wizarr: its admin account and the API key GoatMediaStackarr uses, made for you (the interface puts them in Wizarr).
    ...(runs('wizarr') ? { wizarrUser: () => 'goat-admin', wizarrPass: password, wizarrKey: () => crypto.randomBytes(24).toString('base64url') } : {}),
  };
  let changed = false;
  for (const [k, make] of Object.entries(want)) if (!s[k]) { s[k] = make(); changed = true; }
  return { secrets: s, changed };
}

// ---------- per-engine settings ----------
function arrConfig(existing, eng, apiKey) {
  let x = existing;
  // Read an existing key so a migrated Sonarr/Radarr keeps working with apps outside the container.
  const keep = xmlGet(existing, 'ApiKey');
  x = xmlSet(x, 'BindAddress', '127.0.0.1');
  x = xmlSet(x, 'Port', eng.port);
  x = xmlSet(x, 'UrlBase', eng.base);
  x = xmlSet(x, 'ApiKey', keep || apiKey);
  x = xmlSet(x, 'AuthenticationMethod', 'External');
  x = xmlSet(x, 'AuthenticationRequired', 'DisabledForLocalAddresses');
  x = xmlSet(x, 'LaunchBrowser', 'False');
  x = xmlSet(x, 'UpdateMechanism', 'Docker');
  x = xmlSet(x, 'AnalyticsEnabled', 'False');
  x = xmlSet(x, 'EnableSsl', 'False');
  if (!xmlGet(x, 'InstanceName')) x = xmlSet(x, 'InstanceName', eng.name);
  if (!xmlGet(x, 'LogLevel')) x = xmlSet(x, 'LogLevel', 'info');
  return { text: x, apiKey: keep || apiKey };
}

// qBittorrent's incoming port. 6881-6889 (the old default range) is blocked by many trackers, so a high port is used.
const OLD_TORRENT_PORT = '6881';
const torrentPort = (env = process.env) => { const p = parseInt(env.TORRENT_PORT, 10); return p >= 1024 && p <= 65535 ? String(p) : '50413'; };

function qbitConfig(existing, s, vpnIface, env = process.env) {
  let x = existing || '';
  const first = !existing;
  x = iniSet(x, 'LegalNotice', 'Accepted', 'true');
  x = iniSet(x, 'Preferences', 'WebUI\\Address', '127.0.0.1');
  x = iniSet(x, 'Preferences', 'WebUI\\Port', E.ENGINES.qbittorrent.port);
  x = iniSet(x, 'Preferences', 'WebUI\\LocalHostAuth', 'false');
  x = iniSet(x, 'Preferences', 'WebUI\\HostHeaderValidation', 'false');
  // Only reachable from inside the container or through the signed-in /engines/qbittorrent/ page.
  x = iniSet(x, 'Preferences', 'WebUI\\CSRFProtection', 'false');
  x = iniSet(x, 'Preferences', 'WebUI\\Username', s.qbitUser);
  if (first || !/WebUI\\Password_PBKDF2/.test(x)) x = iniSet(x, 'Preferences', 'WebUI\\Password_PBKDF2', `"${qbitHash(s.qbitPass)}"`);
  // Binding to the VPN interface is a second lock on top of the firewall kill switch.
  x = iniSet(x, 'BitTorrent', 'Session\\Interface', vpnIface || '');
  x = iniSet(x, 'BitTorrent', 'Session\\InterfaceName', vpnIface || '');
  if (first) {
    x = iniSet(x, 'BitTorrent', 'Session\\DefaultSavePath', `${E.DIRS.torrents}/complete`);
    x = iniSet(x, 'BitTorrent', 'Session\\TempPath', `${E.DIRS.torrents}/incomplete`);
    x = iniSet(x, 'BitTorrent', 'Session\\TempPathEnabled', 'true');
    x = iniSet(x, 'BitTorrent', 'Session\\QueueingSystemEnabled', 'true');
  }
  // The port: set on a new install, when TORRENT_PORT asks for one, or when it is still the old blocked 6881.
  // A port picked by hand in qBittorrent is kept. (With VPN port forwarding the VPN sets it while connected.)
  const cur = (x.match(/^Session\\Port=(\d+)\s*$/m) || [])[1];
  if (first || env.TORRENT_PORT || !cur || cur === OLD_TORRENT_PORT) x = iniSet(x, 'BitTorrent', 'Session\\Port', torrentPort(env));
  return x;
}

// ---------- rTorrent (for ruTorrent) ----------
// Written at every start. Changes of your own go in rtorrent.local.rc next to it, which is read last.
function rtorrentConfig(env = process.env) {
  const R = `${E.CONFIG}/rutorrent`, port = (() => { const p = parseInt(env.RUTORRENT_TORRENT_PORT, 10); return p >= 1024 && p <= 65535 ? p : 50414; })();
  return [
    '# Written by GoatMediaStackarr at every start. Put changes of your own in rtorrent.local.rc (read last).',
    `session.path.set = ${R}/session`,
    `directory.default.set = ${E.DIRS.torrents}/complete`,
    // XML-RPC only inside the container: ruTorrent's page and the other apps reach rTorrent through it.
    `network.scgi.open_port = 127.0.0.1:${E.ENGINES.rutorrent.rpc}`,
    `network.listen.port.range.set = ${port}-${port}`,
    'network.listen.port.random.set = no',
    'network.xmlrpc.size_limit.set = 16M',
    'system.daemon.set = true',
    'system.umask.set = 0002',
    'dht.mode.set = auto',
    'protocol.pex.set = yes',
    'trackers.use_udp.set = yes',
    'protocol.encryption.set = allow_incoming,try_outgoing,enable_retry',
    'pieces.hash.on_completion.set = no',
    `try_import = ${R}/rtorrent.local.rc`,
    '',
  ].join('\n');
}

// ---------- Deluge ----------
// Deluge's settings files are two JSON objects in a row: a small version header, then the settings.
const delugeRead = text => { const t = String(text || ''), i = t.indexOf('}{'); try { return JSON.parse(i >= 0 ? t.slice(i + 1) : t); } catch { return {}; } };
const delugeWrite = (version, cfg) => JSON.stringify(version, null, 2) + JSON.stringify(cfg, null, 2);
function delugeCore(existing, env = process.env) {
  const first = !existing, c = delugeRead(existing);
  const port = (() => { const p = parseInt(env.DELUGE_TORRENT_PORT, 10); return p >= 1024 && p <= 65535 ? p : 50415; })();
  if (first) Object.assign(c, {
    download_location: `${E.DIRS.torrents}/incomplete`, move_completed: true, move_completed_path: `${E.DIRS.torrents}/complete`,
    random_port: false, listen_ports: [port, port], copy_torrent_file: false, new_release_check: false,
  });
  // Only inside the container; the Web UI (port 8112) is the way in. Labels are how categories work.
  c.allow_remote = false; c.daemon_port = E.ENGINES.deluge.daemon;
  c.enabled_plugins = [...new Set([...(c.enabled_plugins || []), 'Label'])];
  if (env.DELUGE_TORRENT_PORT) { c.random_port = false; c.listen_ports = [port, port]; }
  return delugeWrite({ file: 1, format: 1 }, c);
}
function delugeWeb(existing, s) {
  const c = delugeRead(existing);
  // The Web UI password GoatMediaStackarr made (Stack page, "Logins made for you"); Deluge checks sha1(salt + password).
  const salt = c.pwd_salt && c.pwd_sha1 && crypto.createHash('sha1').update(c.pwd_salt + s.delugePass).digest('hex') === c.pwd_sha1 ? c.pwd_salt : crypto.randomBytes(20).toString('hex');
  Object.assign(c, { port: E.ENGINES.deluge.port, interface: '0.0.0.0', https: false, first_login: false, show_session_speed: true, check_new_releases: false,
    pwd_salt: salt, pwd_sha1: crypto.createHash('sha1').update(salt + s.delugePass).digest('hex') });
  return delugeWrite({ file: 2, format: 1 }, c);
}

// ---------- Transmission, NZBGet, Emby ----------
// Transmission's settings.json (it rewrites the file when it stops, so this runs before it starts). Only inside the
// container: its page opens through GoatMediaStackarr (/engines/transmission/web/), for admins.
function transmissionConfig(existing, env = process.env) {
  let c = {}; try { c = JSON.parse(existing || '{}') || {}; } catch {}
  const first = !existing;
  Object.assign(c, { 'rpc-enabled': true, 'rpc-bind-address': '127.0.0.1', 'rpc-port': E.ENGINES.transmission.port, 'rpc-url': E.ENGINES.transmission.base + '/',
    'rpc-authentication-required': false, 'rpc-whitelist-enabled': true, 'rpc-whitelist': '127.0.0.1,::1', 'rpc-host-whitelist-enabled': false,
    'peer-port': Number(env.TRANSMISSION_PORT) || E.ENGINES.transmission.peer, 'port-forwarding-enabled': false, 'umask': 2 });
  if (first) Object.assign(c, { 'download-dir': `${E.DIRS.torrents}/complete`, 'incomplete-dir': `${E.DIRS.torrents}/incomplete`, 'incomplete-dir-enabled': true,
    'start-added-torrents': true, 'ratio-limit-enabled': false, 'dht-enabled': true, 'pex-enabled': true, 'lpd-enabled': false });
  return JSON.stringify(c, null, 4) + '\n';
}
// NZBGet's nzbget.conf: plain "Name=value" lines. Starts from the template its release ships.
function confSet(text, k, v) {
  const re = new RegExp(`^${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}=.*$`, 'm'), line = `${k}=${v}`;
  return re.test(text) ? text.replace(re, () => line) : text.replace(/\n?$/, '\n') + line + '\n';
}
function nzbgetConfig(existing, template) {
  let x = existing || template || '';
  const first = !existing;
  const set = (k, v) => { x = confSet(x, k, v); };
  set('ControlIP', '127.0.0.1'); set('ControlPort', E.ENGINES.nzbget.port);
  // Only reachable inside the container (Sonarr and the others, and its page through GoatMediaStackarr), so no password.
  set('ControlUsername', ''); set('ControlPassword', ''); set('SecureControl', 'no'); set('UpdateCheck', 'none');
  set('WebDir', '/opt/nzbget/webui'); set('ConfigTemplate', '/opt/nzbget/nzbget.conf');
  if (first) {
    set('MainDir', `${E.DIRS.usenet}/nzbget`); set('DestDir', `${E.DIRS.usenet}/complete`); set('InterDir', `${E.DIRS.usenet}/incomplete`);
    set('LogFile', `${E.CONFIG}/nzbget/nzbget.log`); set('WriteLog', 'rotate'); set('RotateLog', '3');
    set('UnrarCmd', '/opt/nzbget/unrar'); set('SevenZipCmd', '/opt/nzbget/7za');
    set('Category1.Name', 'movies'); set('Category2.Name', 'tv'); set('Category3.Name', 'music'); set('Category4.Name', 'prowlarr');
  }
  return x;
}
// Emby listens on 8097 here (Jellyfin has 8096). Its settings file is made with just the port the first time; Emby
// fills in the rest itself.
function embySystem(existing) {
  const port = E.ENGINES.emby.port;
  if (!existing) return `<?xml version="1.0"?>\n<ServerConfiguration>\n  <HttpServerPortNumber>${port}</HttpServerPortNumber>\n  <PublicPort>${port}</PublicPort>\n</ServerConfiguration>\n`;
  return existing.replace(/<HttpServerPortNumber>8096<\/HttpServerPortNumber>/, `<HttpServerPortNumber>${port}</HttpServerPortNumber>`).replace(/<PublicPort>8096<\/PublicPort>/, `<PublicPort>${port}</PublicPort>`);
}

function sabConfig(existing, s) {
  let x = existing || '';
  const first = !existing;
  const set = (sec, k, v) => { x = iniSet(x, sec, k, v, ' = '); };
  set('misc', 'host', '127.0.0.1');
  set('misc', 'port', E.ENGINES.sabnzbd.port);
  set('misc', 'url_base', E.ENGINES.sabnzbd.base);
  set('misc', 'api_key', s.sabnzbd);
  set('misc', 'nzb_key', s.sabnzbdNzb);
  set('misc', 'host_whitelist', 'localhost, 127.0.0.1');
  set('misc', 'inet_exposure', '0');
  if (first) {
    set('misc', 'download_dir', `${E.DIRS.usenet}/incomplete`);
    set('misc', 'complete_dir', `${E.DIRS.usenet}/complete`);
    set('misc', 'permissions', '775');
    x += '\n[categories]\n[[*]]\nname = *\norder = 0\npp = 3\nscript = None\ndir = ""\npriority = 0\n' +
      ['tv', 'movies', 'music'].map((c, i) => `[[${c}]]\nname = ${c}\norder = ${i + 1}\npp = ""\nscript = Default\ndir = ${c}\npriority = -100\n`).join('');
  }
  return x;
}

function bazarrConfig(s) {
  const y = (o, ind = '') => Object.entries(o).map(([k, v]) => v && typeof v === 'object'
    ? `${ind}${k}:\n${y(v, ind + '  ')}` : `${ind}${k}: ${typeof v === 'string' ? `'${v}'` : v}`).join('\n');
  const arr = (k) => ({ ip: '127.0.0.1', port: E.ENGINES[k].port, base_url: E.ENGINES[k].base, apikey: s[k], ssl: false });
  return y({
    general: { ip: '127.0.0.1', port: E.ENGINES.bazarr.port, base_url: E.ENGINES.bazarr.base, use_sonarr: true, use_radarr: true },
    auth: { apikey: s.bazarr },
    sonarr: arr('sonarr'),
    radarr: arr('radarr'),
  }) + '\n';
}

// Plex keeps its sign-in token and server ID in Preferences.xml once it is claimed.
function plexPrefs(file = E.PLEX_PREFS()) {
  const x = readText(file) || '';
  const attr = n => { const m = x.match(new RegExp(`\\b${n}="([^"]*)"`)); return m ? m[1] : ''; };
  return { token: attr('PlexOnlineToken'), id: attr('ProcessedMachineIdentifier') };
}

function tautulliConfig(existing, s, plex) {
  let x = existing || '';
  const set = (k, v) => { x = iniSet(x, 'General', k, v, ' = '); };
  set('http_host', '127.0.0.1');
  set('http_port', E.ENGINES.tautulli.port);
  set('http_root', E.ENGINES.tautulli.base);
  set('api_enabled', '1');
  set('api_key', s.tautulli);
  set('launch_browser', '0');
  set('check_github', '0');
  // Tautulli 2.19 sets a random password on a first start (or on upgrade without one) and only writes it to its log.
  // GoatMediaStackarr gives it a password of its own instead and signs in with it when an admin opens Tautulli
  // (basic auth, which the proxy adds). Only an empty password or that temporary one is replaced: a password you
  // chose in Tautulli yourself stays.
  const val = k => iniGet(x, 'General', k).replace(/^"(.*)"$/, '$1');
  const pw = val('http_password'), gen = val('http_generated_password');
  if (s.tautulliPass && (!pw || pw === gen)) {
    if (!val('http_username')) set('http_username', 'tautulli');
    set('http_password', s.tautulliPass); set('http_generated_password', '');
    set('http_hash_password', '0'); set('http_hashed_password', '1'); set('http_basic_auth', '1');
  }
  // Tautulli 2.19 calls a settings file without these four sections damaged and starts from a copy.
  for (const sec of ['Advanced', 'PMS', 'Monitoring']) if (!new RegExp(`^\\[${sec}\\]\\s*$`, 'm').test(x)) x = x.replace(/\n*$/, '\n') + `\n[${sec}]\n`;
  // Connect Tautulli to Plex: the built-in one once it has been claimed, or your own (plex.ip and friends set).
  if (plex && plex.token && plex.id) {
    const pms = (k, v) => { x = iniSet(x, 'PMS', k, v, ' = '); };
    pms('pms_ip', plex.ip || '127.0.0.1'); pms('pms_port', plex.port || E.ENGINES.plex.port); pms('pms_ssl', plex.ssl ? '1' : '0'); pms('pms_is_remote', '0');
    pms('pms_url', plex.url || E.url('plex')); pms('pms_token', plex.token); pms('pms_identifier', plex.id);
    set('first_run_complete', '1');
  }
  return x;
}

// ---------- main ----------
// Seerr looks up TMDB for nearly everything; a lookup that times out shows as "getaddrinfo EAI_AGAIN api.themoviedb.org".
// Its DNS cache keeps answers for a while, so one slow answer from the network's DNS no longer fails a request, and
// IPv4 first avoids waiting on IPv6 addresses most home networks cannot reach. Set once; a later change in Seerr stays.
function seerrNetwork(file, done) {
  if (fs.existsSync(done)) return 'kept';
  const t = readText(file); if (!t) return 'no settings yet';
  let j; try { j = JSON.parse(t); } catch { return 'unreadable'; }
  const n = j.network = j.network || {};
  n.forceIpv4First = true;
  n.dnsCache = { forceMinTtl: 0, forceMaxTtl: -1, ...(n.dnsCache || {}), enabled: true };
  writeText(file, JSON.stringify(j, null, 1)); writeText(done, new Date().toISOString() + '\n');
  return 'set';
}

// Seerr reads TMDB for nearly everything, and some internet providers (Jio, for one) cut connections to it. With the
// VPN on, Seerr is pointed at the VPN helper's HTTPS relay (127.0.0.1:8899) as its proxy, with the home network,
// this container and the apps here left direct. Off again when the VPN is off. A proxy you set in Seerr yourself is
// left alone. TMDB_VPN=false keeps Seerr direct.
const RELAY = { hostname: '127.0.0.1', port: 8899 };
function seerrProxy(file, env = process.env) {
  const t = readText(file); if (!t) return 'no settings yet';
  let j; try { j = JSON.parse(t); } catch { return 'unreadable'; }
  const n = j.network = j.network || {}, p = n.proxy || {};
  const ours = p.hostname === RELAY.hostname && +p.port === RELAY.port;
  if (p.enabled && !ours) return 'your own proxy';
  const want = /^true$/i.test(env.VPN_ENABLED || '') && !/^(0|false|no|off)$/i.test(env.TMDB_VPN || '');
  // The apps Seerr talks to stay direct, also when they are set by a name ("tower") rather than an address.
  const names = [j.plex && j.plex.ip, j.jellyfin && j.jellyfin.ip, j.tautulli && j.tautulli.hostname, ...[].concat(j.radarr || [], j.sonarr || []).map(x => x && x.hostname)]
    .map(h => String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[:/].*$/, '')).filter(h => /^[a-z0-9.-]+$/.test(h) && !/^\d+\.\d+\.\d+\.\d+$/.test(h));
  const bypass = ['localhost', '*.local', '*.lan', '*.home', '*.internal', '*.plex.direct', ...new Set(names)].join(',');
  if (want === !!(p.enabled && ours) && (!want || p.bypassFilter === bypass)) return want ? 'on' : 'off';
  n.proxy = want ? { enabled: true, hostname: RELAY.hostname, port: RELAY.port, useSsl: false, user: '', password: '', bypassFilter: bypass, bypassLocalAddresses: true }
    : { ...p, enabled: false };
  let st = null; try { st = fs.statSync(file); } catch {}
  writeText(file, JSON.stringify(j, null, 1));
  if (st) try { fs.chownSync(file, st.uid, st.gid); } catch {}
  return want ? 'turned on' : 'turned off';
}

function run(env = process.env) {
  const C = E.CONFIG;
  const puid = Number(env.PUID || 99), pgid = Number(env.PGID || 100);
  const on = E.enabled(env);
  const vpn = E.vpnApps(env);
  const goatDir = `${C}/goat`;
  fs.mkdirSync(goatDir, { recursive: true });
  seerrNetwork(`${C}/seerr/settings.json`, `${goatDir}/seerr-network.done`);
  const secFile = `${goatDir}/secrets.json`;
  const { secrets: s, changed } = loadSecrets(secFile, on);
  if (changed) fs.writeFileSync(secFile, JSON.stringify(s, null, 1), { mode: 0o600 });

  const made = [];
  const dirs = [
    ...Object.values(E.DIRS),
    `${E.DIRS.torrents}/incomplete`, `${E.DIRS.torrents}/complete`,
    `${E.DIRS.usenet}/incomplete`, `${E.DIRS.usenet}/complete`,
    `${C}/ui`, `${C}/vpn`, ...Object.keys(E.ENGINES).map(k => `${C}/${k}`),
  ];
  for (const d of dirs) if (!fs.existsSync(d)) { fs.mkdirSync(d, { recursive: true }); made.push(d); }

  const keys = {};
  for (const k of ['sonarr', 'radarr', 'lidarr', 'prowlarr']) {
    const f = `${C}/${k}/config.xml`;
    const r = arrConfig(readText(f), E.ENGINES[k], s[k]);
    writeText(f, r.text); keys[k] = r.apiKey;
  }

  const qf = `${C}/qbittorrent/qBittorrent/config/qBittorrent.conf`;
  writeText(qf, qbitConfig(readText(qf), s, vpn.includes('qbittorrent') ? 'goatvpn' : '', env));

  const sf = `${C}/sabnzbd/sabnzbd.ini`;
  writeText(sf, sabConfig(readText(sf), s));

  const bf = `${C}/bazarr/config/config.yaml`;
  if (!fs.existsSync(bf)) writeText(bf, bazarrConfig({ ...s, ...keys }));

  if (on.includes('rutorrent')) {
    writeText(`${C}/rutorrent/rtorrent.rc`, rtorrentConfig(env));
    for (const d of ['session', 'share', 'tmp']) fs.mkdirSync(`${C}/rutorrent/${d}`, { recursive: true });
  }
  if (on.includes('deluge')) {
    const dc = `${C}/deluge/core.conf`, dw = `${C}/deluge/web.conf`;
    writeText(dc, delugeCore(readText(dc), env));
    writeText(dw, delugeWeb(readText(dw), s));
  }

  if (on.includes('transmission')) { const f = `${C}/transmission/settings.json`; writeText(f, transmissionConfig(readText(f), env)); }
  if (on.includes('nzbget')) {
    const f = `${C}/nzbget/nzbget.conf`;
    writeText(f, nzbgetConfig(readText(f), readText('/opt/nzbget/nzbget.conf')));
    for (const d of ['nzbget', 'complete', 'incomplete']) fs.mkdirSync(`${E.DIRS.usenet}/${d}`, { recursive: true });
  }
  if (on.includes('emby')) { const f = `${C}/emby/data/config/system.xml`; writeText(f, embySystem(readText(f))); }

  const tf = `${C}/tautulli/config.ini`;
  const plex = on.includes('plex') ? plexPrefs() : null;
  writeText(tf, tautulliConfig(readText(tf), s, plex));

  // Tells the UI which apps exist and how to reach them. wire.js adds Jellyfin and Seerr keys once they exist.
  const mf = `${goatDir}/managed.json`;
  let managed = {};
  try { managed = JSON.parse(fs.readFileSync(mf, 'utf8')); } catch {}
  const svc = (k, extra) => ({ key: k, type: k, name: E.ENGINES[k].name, url: E.url(k), ...extra });
  const want = {
    sonarr: svc('sonarr', { apiKey: keys.sonarr }),
    radarr: svc('radarr', { apiKey: keys.radarr }),
    lidarr: svc('lidarr', { apiKey: keys.lidarr }),
    prowlarr: svc('prowlarr', { apiKey: keys.prowlarr }),
    bazarr: svc('bazarr', { apiKey: s.bazarr }),
    qbittorrent: svc('qbittorrent', { user: s.qbitUser, pass: s.qbitPass }),
    rutorrent: svc('rutorrent', { user: s.rutorrentUser, pass: s.rutorrentPass }),
    deluge: svc('deluge', { pass: s.delugePass }),
    transmission: svc('transmission', {}),
    nzbget: svc('nzbget', {}),
    emby: svc('emby', { apiKey: (managed.services || []).find(x => x.key === 'emby')?.apiKey || '' }),
    sabnzbd: svc('sabnzbd', { apiKey: s.sabnzbd }),
    tautulli: svc('tautulli', { apiKey: s.tautulli }),
    jellyfin: svc('jellyfin', { apiKey: (managed.services || []).find(x => x.key === 'jellyfin')?.apiKey || '' }),
    seerr: svc('seerr', { apiKey: (managed.services || []).find(x => x.key === 'seerr')?.apiKey || '' }),
    wizarr: svc('wizarr', { apiKey: s.wizarrKey || '' }),
    plex: svc('plex', { apiKey: (plex && plex.token) || (managed.services || []).find(x => x.key === 'plex')?.apiKey || '' }),
  };
  // Apps the interface has no screen of its own for (FlareSolverr) are listed separately, for the Stack page.
  const extras = [...new Set([...on, ...(String(env.GOAT_FILEBROWSER || 'true').toLowerCase() === 'false' ? [] : ['filebrowser'])])]
    .filter(k => !want[k] && E.ENGINES[k]).map(k => ({ key: k, name: E.ENGINES[k].name }));
  managed = { version: 1, services: on.map(k => want[k]).filter(Boolean), extras, vpn: { enabled: vpn.length > 0, apps: vpn } };
  fs.writeFileSync(mf, JSON.stringify(managed, null, 1), { mode: 0o600 });

  // Hand everything to the user the engines run as. Only folders made just now are changed under the media
  // and downloads folders,
  // so an existing media library is never re-owned.
  const chownTree = d => {
    try { fs.chownSync(d, puid, pgid); } catch { return; }
    let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch {}
    for (const e of ents) { const p = path.join(d, e.name); if (e.isDirectory()) chownTree(p); else try { fs.chownSync(p, puid, pgid); } catch {} }
  };
  if (process.getuid && process.getuid() === 0) {
    // Only walk a folder when its owner is wrong (first start, or PUID/PGID changed): Jellyfin's can hold many files.
    for (const k of [...Object.keys(E.ENGINES), 'ui', 'vpn', 'goat']) {
      const d = `${C}/${k}`; let st; try { st = fs.statSync(d); } catch { continue; }
      if (st.uid !== puid || st.gid !== pgid) chownTree(d);
      // A folder inside it with the wrong owner (rutorrent/session after a restore done as root, say) is fixed too,
      // or the app cannot write there ("Could not lock session directory: Permission denied").
      else for (const f of fs.readdirSync(d)) { const q = path.join(d, f); try { const s2 = fs.lstatSync(q); if (s2.uid === puid && s2.gid === pgid) continue; if (s2.isDirectory()) chownTree(q); else if (s2.isFile()) fs.chownSync(q, puid, pgid); } catch {} }
    }
    for (const d of made.filter(d => !d.startsWith(C + '/'))) try { fs.chownSync(d, puid, pgid); } catch {}
  }
  return { secrets: s, keys, managed, made };
}

// The value of one setting in an ini file, or ''.
const iniGet = (text, section, k) => {
  const m = String(text || '').match(new RegExp(`\\[${section}\\][^\\[]*?^${k}[ \\t]*=[ \\t]*(.*)$`, 'm'));
  return m ? m[1].trim() : '';
};

// Called just before Tautulli starts: point it at the built-in Plex if that is linked by now, or else at your
// own Plex (Settings, then Apps in the interface). Your own Plex is only filled in while Tautulli has no Plex
// yet or already uses that same one, so a Tautulli you set up by hand is left alone.
async function tautulliStart(env = process.env) {
  const tf = `${E.CONFIG}/tautulli/config.ini`, cur = readText(tf), s = loadSecrets(`${E.CONFIG}/goat/secrets.json`).secrets;
  let plex = null, where = '';
  const p = plexPrefs();
  if (E.enabled(env).includes('plex')) { if (p.token) { plex = p; where = 'the built-in Plex'; } }
  else {
    const ext = E.externalPlex(env), had = iniGet(cur, 'PMS', 'pms_token'), hadUrl = iniGet(cur, 'PMS', 'pms_url').replace(/\/+$/, '');
    if (ext && (!had || hadUrl === ext.url)) {
      try {
        const r = await fetch(`${ext.url}/identity`, { headers: { 'X-Plex-Token': ext.token, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
        const id = r.ok ? ((await r.json()).MediaContainer || {}).machineIdentifier : '';
        if (id) { plex = { token: ext.token, id, ip: ext.ip, port: ext.port, ssl: ext.useSsl, url: ext.url }; where = `your Plex at ${ext.url}`; }
        else console.log(`[goat-init] Your Plex at ${ext.url} did not answer (${r.status}); Tautulli starts without it.`);
      } catch (e) { console.log(`[goat-init] Could not reach your Plex at ${ext.url} (${e.message}); Tautulli starts without it.`); }
    }
  }
  writeText(tf, tautulliConfig(cur, s, plex));
  try { fs.chownSync(tf, Number(env.PUID || 99), Number(env.PGID || 100)); } catch {}
  console.log(plex ? `[goat-init] Tautulli connected to ${where}.` : '[goat-init] Tautulli starts without a Plex server; add one in Tautulli or under Settings, then Apps.');
  return plex;
}

if (require.main === module && process.argv[2] === 'seerr') {
  const r = seerrProxy(`${E.CONFIG}/seerr/settings.json`, require('./settings').effectiveEnv());
  if (r === 'turned on') console.log('[goat-init] Seerr goes to TMDB through the VPN (the apps here and your home network directly).');
  if (r === 'turned off') console.log('[goat-init] Seerr goes to TMDB directly again.');
} else if (require.main === module && process.argv[2] === 'tautulli') {
  tautulliStart(require('./settings').effectiveEnv()).catch(e => console.error('[goat-init] Tautulli setup failed:', e.message));
} else if (require.main === module) {
  try {
    const r = run(require('./settings').effectiveEnv());
    console.log(`[goat-init] ready. Engines: ${r.managed.services.map(x => x.name).join(', ')}. VPN apps: ${r.managed.vpn.apps.join(', ') || 'none'}.`);
  } catch (e) {
    console.error('[goat-init] failed:', e && e.stack || e);
    process.exit(1);
  }
}

module.exports = { run, seerrNetwork, seerrProxy, rtorrentConfig, delugeCore, delugeWeb, delugeRead, transmissionConfig, nzbgetConfig, confSet, embySystem, plexPrefs, iniSet, xmlSet, xmlGet, qbitHash, arrConfig, qbitConfig, sabConfig, bazarrConfig, tautulliConfig, tautulliStart, iniGet, torrentPort, loadSecrets };
