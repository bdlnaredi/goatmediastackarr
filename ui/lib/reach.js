// "Can my friends reach it?": checks the addresses your apps have from outside the home (a Cloudflare hostname, say)
// the way a friend's phone would: the name is looked up, the address is opened, and the answer must come from the
// right app. With the VPN on the check goes out through the VPN, so it really comes from outside your home.
'use strict';
const dns = require('dns').promises, net = require('net');

const privateIp = ip => {
  if (net.isIPv4(ip)) { const [a, b] = ip.split('.').map(Number); return a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || a === 0; }
  const x = String(ip).toLowerCase(); if (x.startsWith('::ffff:')) return privateIp(x.slice(7));
  return x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x);
};

// What each app answers with, so a page from another app (or Cloudflare's error page) is not taken for it.
const PROBE = {
  goat: { path: '/', is: t => /GoatMediaStackarr/i.test(t) },
  seerr: { path: '/api/v1/status', is: t => /"version"\s*:/.test(t) },
  jellyfin: { path: '/System/Info/Public', is: t => /"ServerName"|"Version"/.test(t) },
  emby: { path: '/System/Info/Public', is: t => /"ServerName"|"Version"/.test(t) },
  wizarr: { path: '/', is: t => /wizarr/i.test(t) },
  plex: { path: '/identity', is: t => /machineIdentifier/.test(t) },
};

function explain(r) {
  if (r.dns === 'none') return 'This name does not exist on the internet. Check the hostname in Cloudflare (or your DNS).';
  if (r.private) return 'This name points at an address inside your home, so it only works at home. Friends need a Cloudflare tunnel, Tailscale or a forwarded port.';
  if (r.error === 'timeout') return 'Nothing answered in 15 seconds.';
  if (r.error === 'refused') return 'The address answered, but nothing is listening there (connection refused).';
  if (r.error === 'tls') return 'Its security certificate is not valid for this name, so phones and browsers will refuse it.';
  if (r.error) return 'It could not be opened (' + r.error + ').';
  if (r.status === 530 || r.status === 1033) return 'Cloudflare cannot reach your server: the tunnel (cloudflared) is not running, or this hostname is not in the tunnel.';
  if (r.status === 502 || r.status === 504) return 'Cloudflare reached your tunnel, but not the app: check the address the tunnel sends this hostname to (Unraid\'s address and the app\'s port).';
  if (r.access) return 'It asks for a Cloudflare Access sign-in first. Friends need to be allowed in Cloudflare Access (phone apps usually cannot get past it).';
  if (r.status === 401 || r.status === 403) return r.app ? '' : 'It answered "not allowed" (' + r.status + '). A firewall rule or Cloudflare setting may be blocking visitors.';
  if (r.status >= 400) return 'It answered with an error (' + r.status + ').';
  if (!r.app) return 'Something answered, but not this app. The hostname may point at the wrong port.';
  return '';
}

/** Checks one outside address for an app ("seerr", "jellyfin", "plex", "goat", …). */
async function check(url, kind, o = {}) {
  const out = { kind, url, via: o.viaVpn ? 'vpn' : 'server' };
  let u; try { u = new URL(url); } catch { return { ...out, ok: false, problem: 'This is not a web address.' }; }
  if (/(^|\.)plex\.tv$/i.test(u.hostname)) return { ...out, skipped: true, ok: true, problem: '', note: 'This is Plex\'s own site. Whether friends reach your Plex is Plex\'s Remote Access, checked below.' };
  try {
    const l = net.isIP(u.hostname) ? [{ address: u.hostname }] : await (o.lookup || dns.lookup)(u.hostname, { all: true });
    out.addresses = l.map(a => a.address).slice(0, 4);
    out.private = l.length > 0 && l.every(a => privateIp(a.address));
  } catch { out.dns = 'none'; }
  if (!out.dns && !out.private) {
    const p = PROBE[kind] || { path: '/', is: () => true };
    const t0 = Date.now();
    try {
      const r = await (o.fetch || fetch)(u.origin + u.pathname.replace(/\/+$/, '') + p.path, { redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0 (GoatMediaStackarr outside check)', Accept: '*/*' } });
      out.status = r.status; out.ms = Date.now() - t0;
      const loc = r.headers.get('location') || '';
      out.access = /cloudflareaccess\.com|\/cdn-cgi\/access\//i.test(loc);
      let text = ''; try { text = (await r.text()).slice(0, 200000); } catch {}
      // A redirect to the app's own sign-in page still shows the app answered.
      const same = (() => { try { return new URL(loc, u.origin).hostname === u.hostname; } catch { return false; } })();
      out.app = (r.status < 400 || r.status === 401) && (p.is(text) || (r.status >= 300 && r.status < 400 && !out.access && same && kind !== 'goat'));
    } catch (e) {
      const c = String((e && e.cause && (e.cause.code || e.cause.message)) || (e && e.name) || e);
      out.error = /Timeout|Abort/i.test(c) ? 'timeout' : /ECONNREFUSED/.test(c) ? 'refused' : /CERT|SSL|TLS|self.signed|altname/i.test(c) ? 'tls' : c.slice(0, 80);
    }
  }
  out.problem = explain(out);
  out.ok = !out.problem;
  return out;
}

/** Plex's own Remote Access, as your Plex server reports it (Settings, Remote Access in Plex). */
async function plexRemote(get) {
  try {
    const t = await get('/myplex/account');
    const j = t && typeof t === 'object' ? (t.MyPlex || t) : null;
    const a = k => j ? String(j[k] == null ? '' : j[k]) : (new RegExp(`\\b${k}="([^"]*)"`).exec(String(t)) || [])[1] || '';
    const state = a('mappingState'), err = a('mappingError'), signed = a('signInState');
    const ok = state === 'mapped';
    return { kind: 'plex-remote', ok, state, publicAddress: a('publicAddress'), publicPort: a('publicPort'),
      problem: ok ? '' : signed && signed !== 'ok' ? 'Plex is not signed in to your Plex account, so friends cannot see it. Link it on the Stack page (Plex).'
        : state === 'unknown' || !state ? 'Remote Access is off in Plex (Plex, Settings, Remote Access). Friends then only reach Plex through Plex\'s slower relay, or not at all.'
          : 'Plex says it cannot be reached from outside' + (err ? ` (${err})` : '') + '. Forward the port Plex shows under Settings, Remote Access on your router, or turn on UPnP.' };
  } catch (e) { return { kind: 'plex-remote', ok: false, problem: 'Your Plex server could not be asked (' + String(e.message || e).slice(0, 80) + ').' }; }
}

module.exports = { check, plexRemote, privateIp, explain, PROBE };
