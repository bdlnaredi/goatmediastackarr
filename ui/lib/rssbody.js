// An RSS article's description, made safe to show: the feed's HTML (or BBCode) becomes a plain list of pieces, so the
// web page and the app draw text and pictures themselves and nothing from a feed is ever run.
//   { t: 'h' | 'p' | 'li', v: text }   { t: 'img', v: address }
const MAX = 60000, BLOCKS = 200, IMGS = 12;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', times: '×', deg: '°', eacute: 'é', egrave: 'è', laquo: '«', raquo: '»' };
const decode = s => String(s).replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] || all;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1);
  return n > 8 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
});
// Trackers put the member's own key in their addresses; those are never shown.
const KEYQ = /(api_?key|passkey|torrent_?pass|token|secret|pass|auth|rsskey|key|uid)=/i;
function address(v, base, strict) {
  if (!String(v || '').trim()) return '';
  try {
    const u = new URL(decode(v).trim(), /^https?:/i.test(base || '') ? base : undefined);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || KEYQ.test(u.search) || (strict && /[0-9a-z]{28,}/i.test(u.pathname + u.search))) return '';
    return u.href.slice(0, 1000);
  } catch { return ''; }
}
const hideKeys = s => s.replace(/(?:https?:\/\/|magnet:)\S+/gi, u => address(u, '', true));
const BB = /\[\/?(?:b|i|u|s|size|color|colour|center|left|right|quote|font|align|url|spoiler|hide|code|pre|table|tr|td|th|list|mediainfo|note|h[1-6])(?:=[^\]\n]{0,300})?\]/gi;
const BLOCK = /^(p|div|br|li|tr|h[1-6]|table|ul|ol|dl|dt|dd|blockquote|hr|section|article|header|footer|figure|figcaption|pre|center)$/;

function blocks(html, base = '') {
  let s = String(html || '').slice(0, MAX);
  if (!/<[a-z!/]/i.test(s) && /&lt;[a-z/]/i.test(s)) s = decode(s);   // sent as escaped HTML
  s = s.replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/<(script|style|iframe|noscript|object|svg|template|title)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
  s = s.replace(/\[img(?:=[^\]\n]{0,40})?\]\s*(https?:\/\/[^\s[\]"<>]{1,1000})\s*\[\/img\]/gi, '<img src="$1">').replace(/\[\*\]/g, '<li>').replace(BB, '');
  if (!/<(br|p|div|li|tr|table)\b/i.test(s)) s = s.replace(/\r?\n/g, '<br>');   // plain text: its lines are the lines
  const out = [], seen = new Set(); let text = '', kind = 'p';
  const flush = () => { const v = hideKeys(decode(text)).replace(/[\s\u00a0]+/g, ' ').trim(); if (v && out.length < BLOCKS) out.push({ t: kind, v: v.slice(0, 4000) }); text = ''; };
  const re = /<(\/?)([a-z][a-z0-9]*)((?:"[^"<]*"|'[^'<]*'|[^<>"'])*)>|[^<]+|</gi;
  for (let m; (m = re.exec(s));) {
    if (!m[2]) { text += m[0]; continue; }
    const tag = m[2].toLowerCase(), end = !!m[1];
    if (tag === 'img') {
      const at = n => { const a = m[3].match(new RegExp(`(?:^|\\s)${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i')); return a ? a[1] || a[2] || a[3] || '' : ''; };
      const small = n => { const v = at(n); return /^\d+(px)?$/.test(v) && parseInt(v, 10) <= 32; };   // counters, smileys, flags
      const u = address(at('data-src') || at('src'), base).replace(/^http:/, 'https:');
      if (u && !small('width') && !small('height') && !seen.has(u) && seen.size < IMGS) { flush(); seen.add(u); if (out.length < BLOCKS) out.push({ t: 'img', v: u }); }
      continue;
    }
    if (tag === 'td' || tag === 'th') { text += ' '; continue; }
    if (!BLOCK.test(tag)) continue;
    flush(); kind = end ? 'p' : tag === 'li' ? 'li' : /^h[1-6]$/.test(tag) ? 'h' : tag === 'br' ? kind : 'p';
  }
  flush();
  return out;
}

/** The article's fullest text: feeds use different names for it. */
const bodyOf = a => ['description', 'content:encoded', 'encoded', 'content', 'summary'].map(k => a[k]).filter(v => typeof v === 'string').sort((x, y) => y.length - x.length)[0] || '';
/** Its web page, when that is a page (not the download) and holds no key. */
function pageOf(a) {
  for (const v of [a.link, a.id]) { const u = address(v || '', '', true); if (u && u !== a.torrentURL && !/\.torrent\b|\/(download|dl|rss)\b|download\.php/i.test(u)) return u; }
  return '';
}

/** What a release is of: "Harbor.Lights.S03E01.1080p" → { tv: true, title: 'Harbor Lights' }. null when it does not say. */
function release(name) {
  const s = String(name || '').slice(0, 300).replace(/^\s*(?:[[({][^\])}]*[\])}]\s*)+/, ''), tidy = v => v.replace(/[._]+/g, ' ').replace(/[\s\-([{|:]+$/, '').replace(/\s+/g, ' ').trim();
  let m = s.match(/^(.+?)[\s._\-([]+(?:s\d{1,3}(?:[\s.]?e\d{1,4})?|season[\s.]?\d{1,3}|\d{1,2}x\d{2,3})(?![a-z0-9])/i);
  if (m) { const t = tidy(m[1]), y = t.match(/^(.+?) \(?((?:19|20)\d{2})\)?$/); return { tv: true, title: y ? tidy(y[1]) : t, year: y ? +y[2] : 0 }; }
  m = [...s.matchAll(/[\s._\-([]((?:19|20)\d{2})(?!\d|p\b)/g)].filter(x => x.index > 0 && +x[1] <= new Date().getFullYear() + 1).pop();
  return m ? { tv: false, title: tidy(s.slice(0, m.index)), year: +m[1] } : null;
}
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\(?\b(19|20)\d{2}\)?$/, '').replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '');
/** The search result that is this very title (never just the first one). */
const pick = (rel, list) => (Array.isArray(list) ? list : []).find(x => norm(x.title) === norm(rel.title) && (!rel.year || !x.year || Math.abs(x.year - rel.year) <= 1)) || null;

module.exports = { blocks, bodyOf, pageOf, release, pick, address };
