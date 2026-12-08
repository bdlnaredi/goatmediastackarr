// The site browser: tracker websites (IPTorrents, TorrentDay, TorrentLeech and the like) shown through
// GoatMediaStackarr, optionally through the VPN. Every page, picture and form goes through the server, which keeps
// the site's sign-in cookies, rewrites links so they stay inside the browser, and catches torrent downloads and magnet
// links so they go straight to qBittorrent.
//
// A page's address inside the browser is   /site/<token>/~/<http|https>/<host>/<path>?<query>
// The token stands for one admin and one site; it is the only key, as these pages run in a sandbox without the
// GoatMediaStackarr sign-in (so a site's own scripts can never act as you inside GoatMediaStackarr).
'use strict';

const enc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const unent = s => String(s).replace(/&amp;/g, '&').replace(/&#38;/g, '&').replace(/&quot;/g, '"').replace(/&#x2F;/gi, '/').replace(/&#47;/g, '/');

/** The proxied address for [u] (relative to [base]), or [u] itself when it should stay as it is. */
function prox(u, base, pre) {
  const t = unent(String(u || '')).trim();
  if (!t || /^(#|javascript:|data:|blob:|about:|mailto:|tel:)/i.test(t)) return u;
  if (/^magnet:/i.test(t)) return `${pre}/_grab?m=${encodeURIComponent(t)}`;
  // Relative addresses ("details.php?id=1") already work: the browser resolves them against the proxied page.
  if (!/^(https?:)?\/\//i.test(t) && !t.startsWith('/')) return u;
  let a; try { a = new URL(t, base); } catch { return u; }
  if (!/^https?:$/.test(a.protocol)) return u;
  return `${pre}/~/${a.protocol.slice(0, -1)}/${a.host}${a.pathname}${a.search}${a.hash}`;
}

/** The real address behind a proxied path ("~/https/host/path?q"), or null. */
function real(rest, search = '') {
  const m = /^~\/(https?)\/([^/]+)(\/.*)?$/.exec(rest); if (!m) return null;
  try { return new URL(`${m[1]}://${m[2]}${m[3] || '/'}${search}`); } catch { return null; }
}

const rwCss = (css, base, pre) => String(css)
  .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (all, q, u) => `url(${q}${prox(u, base, pre)}${q})`)
  .replace(/@import\s+(['"])([^'"]+)\1/gi, (all, q, u) => `@import ${q}${prox(u, base, pre)}${q}`);

/** The script added to every page: keeps links, forms, fetch() and XMLHttpRequest inside the browser. */
function shim(base, pre, label) {
  return `<script>(function(){var B=${JSON.stringify(String(base))},P=${JSON.stringify(pre)};
function rw(u){try{if(u==null)return u;var t=String(u).trim();if(!t||/^(#|javascript:|data:|blob:|about:|mailto:|tel:)/i.test(t))return u;
if(/^magnet:/i.test(t))return P+'/_grab?m='+encodeURIComponent(t);if(t.indexOf(P+'/')===0)return u;
if(!/^(https?:)?\\/\\//i.test(t)&&t.charAt(0)!=='/')return u;var a=new URL(t,B);if(!/^https?:$/.test(a.protocol))return u;
return P+'/~/'+a.protocol.slice(0,-1)+'/'+a.host+a.pathname+a.search+a.hash}catch(e){return u}}
var f=window.fetch;if(f)window.fetch=function(i,o){if(typeof i==='string'||i instanceof URL)i=rw(String(i));else if(i&&i.url)i=new Request(rw(i.url),i);return f.call(this,i,o)};
var x=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){arguments[1]=rw(u);return x.apply(this,arguments)};
var w=window.open;window.open=function(u){if(u)arguments[0]=rw(u);return w.apply(this,arguments)};
document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[href]');if(a){var h=a.getAttribute('href'),n=rw(h);if(n!==h)a.setAttribute('href',n)}},true);
document.addEventListener('submit',function(e){var t=e.target,h=t.getAttribute('action');if(h){var n=rw(h);if(n!==h)t.setAttribute('action',n)}},true);
addEventListener('DOMContentLoaded',function(){var d=document.createElement('div');d.textContent=${JSON.stringify(label)};
d.style.cssText='position:fixed;right:10px;bottom:10px;z-index:2147483647;background:rgba(10,12,28,.82);color:#ffd36b;font:600 12px system-ui,sans-serif;padding:6px 10px;border-radius:999px;pointer-events:none';document.body&&document.body.appendChild(d)});
})();</script>`;
}

// For sites built only for desktops: the phone's own width, and nothing wider than the screen (fixed-width page
// frames, wide tables and pictures are squeezed to fit, long names wrap). A small "Desktop view" button at the bottom
// switches back to the site as it is (pinch to zoom), and remembers that for the site.
const MOBILE = key => '<meta name="viewport" content="width=device-width, initial-scale=1" id="goat-vp">'
  + '<style>@media (max-width:900px){html.goat-fit,html.goat-fit body{max-width:100vw!important;min-width:0!important;overflow-x:hidden!important}'
  + 'html.goat-fit body{margin:0!important;padding:4px!important}html.goat-fit body *{max-width:100%!important;box-sizing:border-box}'
  + 'html.goat-fit img,html.goat-fit video,html.goat-fit iframe{height:auto}html.goat-fit table{width:100%!important;table-layout:auto!important}'
  + 'html.goat-fit td,html.goat-fit th{word-break:break-word;overflow-wrap:anywhere;white-space:normal!important;min-width:0!important}'
  + 'html.goat-fit pre{white-space:pre-wrap}html.goat-fit [nowrap]{white-space:normal!important}'
  + 'html.goat-fit .goat-short{white-space:nowrap!important;overflow-wrap:normal!important;word-break:normal!important}}'
  + '#goat-dv{position:fixed;left:8px;bottom:8px;z-index:2147483647;font:600 12px system-ui,sans-serif;padding:6px 10px;border-radius:16px;border:0;'
  + 'background:rgba(20,24,36,.82);color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.3);max-width:none!important}</style>'
  + `<script>(function(){var k=${JSON.stringify('goat-desktop:' + key)},d=false;try{d=localStorage.getItem(k)==='1'}catch(e){}
function set(v){d=v;document.documentElement.classList.toggle('goat-fit',!v);var m=document.getElementById('goat-vp');if(m)m.setAttribute('content',v?'width=1100':'width=device-width, initial-scale=1');
try{localStorage.setItem(k,v?'1':'0')}catch(e){}var b=document.getElementById('goat-dv');if(b)b.textContent=v?'Fit to screen':'Desktop view'}set(d);
document.addEventListener('DOMContentLoaded',function(){if(Math.min(screen.width,innerWidth)>900)return;
var c=document.querySelectorAll('td,th');for(var i=0;i<c.length&&i<4000;i++){var t=c[i].textContent.trim();if(t.length<=14&&!/\s{2}/.test(t))c[i].classList.add('goat-short')}var b=document.createElement('button');b.id='goat-dv';b.type='button';
b.onclick=function(){set(!d)};document.body.appendChild(b);set(d)})})()</script>`;

const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'poster', 'background', 'data-src', 'data-original', 'data-lazy-src', 'data-url']);
const RAW_TAGS = new Set(['script', 'style', 'textarea', 'title', 'xmp']);
const ATTR = /([\s\/]*)([^\s"'>\/=]+)(?:(\s*=\s*)("[^"]*"|'[^']*'|[^\s"'>]+))?/y;
// An attribute value written back the way it came: in the same quotes, so a value inside another attribute (a
// tooltip's HTML in onmouseover="…", say) is never cut open by a quote of the other kind.
const quote = (q, v) => q === "'" ? `'${String(v).replace(/&/g, '&amp;').replace(/'/g, '&#39;')}'` : `"${enc(v)}"`;

/**
 * Rewrites one HTML page so every link, picture, form and style stays inside the browser. It reads the page tag by tag
 * (attribute values, comments and scripts are left whole), so only real attributes of real tags are changed.
 */
function rwHtml(html, base, pre, label) {
  const h = String(html), n = h.length;
  // A <base href> moves where relative links point: follow it, and point it into the browser too.
  const bm = /<base\b[^>]*\bhref\s*=\s*["']?([^"'\s>]+)/i.exec(h);
  if (bm) { try { base = new URL(unent(bm[1]), base).href; } catch {} }
  let out = '', i = 0;
  while (i < n) {
    const lt = h.indexOf('<', i);
    if (lt < 0) { out += h.slice(i); break; }
    out += h.slice(i, lt);
    if (h.startsWith('<!--', lt)) { const e = h.indexOf('-->', lt + 4), end = e < 0 ? n : e + 3; out += h.slice(lt, end); i = end; continue; }
    const tm = /^<([a-zA-Z][\w:-]*)/.exec(h.slice(lt, lt + 80));
    if (!tm) { out += '<'; i = lt + 1; continue; }
    const tag = tm[1].toLowerCase(), attrs = [];
    let j = lt + tm[0].length, rest = '';
    while (j < n && h[j] !== '>') {
      ATTR.lastIndex = j; const a = ATTR.exec(h);
      if (!a || a[0].length === 0) { rest += h[j]; j++; continue; }
      attrs.push({ ws: a[1] || ' ', name: a[2], eq: a[3] || '', raw: a[4] }); j = ATTR.lastIndex;
    }
    const close = j < n ? '>' : '';
    const get = k => { const a = attrs.find(x => x.name.toLowerCase() === k); return a && a.raw != null ? unq(a.raw).v : null; };
    // A content security policy from the site would stop the browser's own helper script: leave it out.
    if (tag === 'meta' && /content-security-policy/i.test(get('http-equiv') || '')) { i = j + 1; continue; }
    // A fixed-width viewport ("width=1200") is a desktop page: left out, so the phone's own width is used instead.
    if (tag === 'meta' && /^viewport$/i.test(get('name') || '') && !/device-width/i.test(get('content') || '')) { i = j + 1; continue; }
    let o = '<' + tm[1];
    for (const a of attrs) {
      const k = a.name.toLowerCase();
      if (k === 'integrity' || k === 'nonce') continue;
      if (a.raw == null) { o += a.ws + a.name; continue; }
      const { q, v } = unq(a.raw);
      let nv = null;
      if (URL_ATTRS.has(k)) { const x = prox(v, base, pre); if (x !== v) nv = x; }
      else if (k === 'srcset') nv = unent(v).split(',').map(p => { const [u, ...r] = p.trim().split(/\s+/); return [prox(u, base, pre), ...r].join(' '); }).join(', ');
      // Pictures inside script attributes (a tooltip's onmouseover="overlib('<img src=…>')", say) load through the browser too.
      else if (k.startsWith('on')) { const w = unent(v), x = w.replace(/\b(src|href)\s*=\s*(\\?["'])([^"'\\\s>]+)\2/gi, (all, at, q, u) => `${at}=${q}${prox(u, base, pre)}${q}`); if (x !== w) nv = x; }
      else if (k === 'style') { const x = rwCss(unent(v), base, pre); if (x !== unent(v)) nv = x; }
      else if (k === 'content' && tag === 'meta' && /refresh/i.test(get('http-equiv') || '')) { const x = unent(v).replace(/(url\s*=\s*)(\S+)/i, (all, b, u) => b + prox(u.replace(/^['"]|['"]$/g, ''), base, pre)); if (x !== unent(v)) nv = x; }
      o += a.ws + a.name + a.eq + (nv == null ? a.raw : quote(q || '"', nv));
    }
    out += o + rest + close; i = j + 1;
    // A script, a style sheet and the like hold text, not tags: copy it up to its closing tag (styles get their links rewritten).
    if (RAW_TAGS.has(tag) && close) {
      const e = h.toLowerCase().indexOf('</' + tag, i), end = e < 0 ? n : e;
      out += tag === 'style' ? rwCss(h.slice(i, end), base, pre) : h.slice(i, end); i = end;
    }
  }
  // Most tracker sites are built for desktops and say nothing about phones, so a phone shows them zoomed out at
  // desktop width. Tell the phone to use its own width, keep pinch zoom, and stop wide pictures and tables from pushing
  // the page sideways. Sites that already have their own mobile layout keep theirs.
  const s = shim(base, pre, label) + (/<meta[^>]+name\s*=\s*["']?viewport/i.test(out) ? '' : MOBILE(pre));
  return /<head\b[^>]*>/i.test(out) ? out.replace(/<head\b[^>]*>/i, m => m + s) : s + out;
}
// An attribute's value without its quotes (and which quote it had).
function unq(raw) { const c = raw[0]; return c === '"' || c === "'" ? { q: c, v: raw.slice(1, -1) } : { q: '', v: raw }; }

// ---------- Cookies: kept on the server, per site, so you sign in to a tracker once ----------
// jar: { "<domain>": { "<name>": { v: value, exp: ms or 0, p: path } } }
function store(jar, host, setCookies) {
  let changed = false;
  for (const line of setCookies || []) {
    const parts = String(line).split(';').map(x => x.trim()), i = parts[0].indexOf('=');
    if (i < 1) continue;
    const name = parts[0].slice(0, i).trim(), v = parts[0].slice(i + 1);
    let dom = host, exp = 0, path = '/';
    for (const a of parts.slice(1)) {
      const [k, ...rest] = a.split('='), val = rest.join('=').trim(), key = k.trim().toLowerCase();
      if (key === 'domain' && val) { const d = val.replace(/^\./, '').toLowerCase(); if (host === d || host.endsWith('.' + d)) dom = d; }
      else if (key === 'max-age') exp = Date.now() + (+val || 0) * 1000;
      else if (key === 'expires' && !exp) { const t = Date.parse(val); if (!isNaN(t)) exp = t; }
      else if (key === 'path' && val.startsWith('/')) path = val;
    }
    jar[dom] = jar[dom] || {};
    if (exp && exp <= Date.now()) { if (jar[dom][name]) { delete jar[dom][name]; changed = true; } }
    else { jar[dom][name] = { v, exp, p: path }; changed = true; }
  }
  return changed;
}
function cookieHeader(jar, host, path = '/') {
  const out = [], now = Date.now();
  for (const [dom, c] of Object.entries(jar || {})) {
    if (!(host === dom || host.endsWith('.' + dom))) continue;
    for (const [name, x] of Object.entries(c)) if ((!x.exp || x.exp > now) && path.startsWith(x.p || '/')) out.push(`${name}=${x.v}`);
  }
  return out.join('; ');
}

/** Is this answer a .torrent file? */
const isTorrent = (headers, url, buf) => /bittorrent/i.test(headers['content-type'] || '') || /filename\*?=[^;]*\.torrent/i.test(headers['content-disposition'] || '')
  || (/\.torrent(\?|$)/i.test(url) && buf && buf[0] === 0x64);

/** A plain little page shown inside the browser after something was sent to qBittorrent. */
const donePage = (ok, title, text) => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>${enc(title)}</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d1c;color:#eef;font:16px system-ui,sans-serif">
<div style="max-width:420px;padding:28px;border-radius:20px;background:#15183a;text-align:center"><div style="font-size:42px">${ok ? '✅' : '⚠️'}</div>
<h2 style="margin:8px 0">${enc(title)}</h2><p style="color:#b8bad8">${enc(text)}</p>
<button onclick="history.back()" style="font:inherit;padding:10px 18px;border-radius:12px;border:0;background:#ffb938;color:#1d1400;font-weight:600">Back to the site</button></div>`;

// ---------- Speed: pictures, styles, scripts and fonts are kept for a while, so pages after the first load quickly ----------
/** Things worth keeping: they are the same on every page, and the slow part of a tracker page. */
const cacheable = ct => /^(image|font)\/|text\/css|javascript|ecmascript|application\/(x-)?font|woff/i.test(String(ct || ''));
/** Text worth compressing on the way to the phone. */
const squeezable = ct => /text\/|javascript|json|xml|svg/i.test(String(ct || ''));

/** A small memory store, oldest out first, limited by total size. */
function memCache({ maxBytes = 120e6, maxItem = 8e6, ttl = 6 * 3600e3 } = {}) {
  const m = new Map(); let size = 0;
  const drop = k => { const e = m.get(k); if (e) { size -= e.buf.length; m.delete(k); } };
  return {
    get(k) { const e = m.get(k); if (!e) return null; if (Date.now() - e.at > ttl) { drop(k); return null; } m.delete(k); m.set(k, e); return e; },
    put(k, e) {
      if (!e.buf || e.buf.length > maxItem) return false;
      drop(k); e.at = Date.now(); m.set(k, e); size += e.buf.length;
      for (const key of m.keys()) { if (size <= maxBytes) break; drop(key); }
      return true;
    },
    clear(prefix) { for (const k of [...m.keys()]) if (!prefix || k.startsWith(prefix)) drop(k); },
    get size() { return size; }, get count() { return m.size; },
  };
}

module.exports = { prox, real, rwHtml, rwCss, store, cookieHeader, isTorrent, donePage, cacheable, squeezable, memCache };
