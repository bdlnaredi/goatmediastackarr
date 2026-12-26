// Box office and film news: films newly in cinemas (India and the US) with what they have taken, and the latest
// Bollywood and Hollywood news, events and awards, from the news sites' own RSS feeds.
// GoatMediaStackarr, GPL-3.0-or-later. No dependencies.
//
// The figures: TMDB's worldwide takings for each film when it has them, and the newest box-office headline that names
// the film (Koimoi, Bollywood Hungama, Deadline …), with the amount it gives (₹ crore, $ million). Every headline links
// to its article: the news stays the sites' own, only the headline and a line of it are shown here.
'use strict';

const DAY = 864e5;
// The news sites' feeds. kind: what they are about; box: box-office reports.
const FEEDS = [
  { id: 'bh', name: 'Bollywood Hungama', url: 'https://www.bollywoodhungama.com/rss/news.xml', kind: 'bollywood' },
  { id: 'koimoi', name: 'Koimoi', url: 'https://www.koimoi.com/feed/', kind: 'bollywood' },
  { id: 'koimoi-bo', name: 'Koimoi', url: 'https://www.koimoi.com/category/box-office/feed/', kind: 'bollywood', box: true },
  { id: 'toi', name: 'Times of India', url: 'https://timesofindia.indiatimes.com/rssfeeds/1081479906.cms', kind: 'bollywood' },
  { id: 'rediff', name: 'Rediff Movies', url: 'https://www.rediff.com/rss/movies.xml', kind: 'bollywood' },
  { id: 'filmfare', name: 'Filmfare', url: 'https://www.filmfare.com/feeds/feeds.xml', kind: 'bollywood' },
  { id: 'deadline', name: 'Deadline', url: 'https://deadline.com/v/film/feed/', kind: 'hollywood' },
  { id: 'deadline-bo', name: 'Deadline', url: 'https://deadline.com/v/box-office/feed/', kind: 'hollywood', box: true },
  { id: 'variety', name: 'Variety', url: 'https://variety.com/feed/', kind: 'hollywood' },
  { id: 'thewrap', name: 'TheWrap', url: 'https://www.thewrap.com/feed/', kind: 'hollywood' },
  { id: 'thr', name: 'The Hollywood Reporter', url: 'https://www.hollywoodreporter.com/c/movies/feed/', kind: 'hollywood' },
];
const BOX = /box[- ]office|collection|crore|opening (day|weekend)|weekend (gross|box)|grosses?\b|earns?\b|mints?\b|\bday \d+\b|worldwide/i;
const EVENT = /award|festival|premiere|screening|red carpet|trailer launch|teaser launch|oscar|golden globe|filmfare|iifa|zee cine|cannes|venice|berlinale|sundance|tiff\b|bafta|emmy|grammy|sag award|critics'? choice|mami\b|event|gala|ceremony|nominat/i;

// ---------- a small RSS / Atom reader ----------
const ent = s => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;|&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const text = s => ent(ent(s)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (x, t) => { const m = new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, 'i').exec(x); return m ? m[1] : ''; };
const attr = (x, t, a) => { const m = new RegExp(`<${t}\\b[^>]*\\b${a}=["']([^"']+)["']`, 'i').exec(x); return m ? ent(m[1]) : ''; };
const safeUrl = u => /^https?:\/\/[^\s"'<>]+$/i.test(String(u || '').trim()) ? String(u).trim() : '';

function parse(xml, feed) {
  const out = [], items = String(xml).match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
  for (const it of items.slice(0, 60)) {
    const title = text(tag(it, 'title')); if (!title) continue;
    let link = text(tag(it, 'link')) || attr(it, 'link', 'href');
    link = safeUrl(link); if (!link) continue;
    const raw = tag(it, 'content:encoded') || tag(it, 'description') || tag(it, 'summary') || tag(it, 'content');
    const img = safeUrl(attr(it, 'media:content', 'url') || attr(it, 'media:thumbnail', 'url') || (/image\//.test(attr(it, 'enclosure', 'type')) || /\.(jpe?g|png|webp)/i.test(attr(it, 'enclosure', 'url')) ? attr(it, 'enclosure', 'url') : '')
      || ((/<img\b[^>]*\bsrc=["']([^"']+)["']/i.exec(ent(raw)) || [])[1] || ''));
    const when = Date.parse(text(tag(it, 'pubDate') || tag(it, 'published') || tag(it, 'updated') || tag(it, 'dc:date'))) || 0;
    const sum = text(raw).slice(0, 300);
    out.push({ title: title.slice(0, 300), link, img, at: when, summary: sum, source: feed.name, kind: feed.kind, box: !!feed.box || BOX.test(title) });
  }
  return out;
}

// ---------- the amount a headline gives ----------
/** "₹ 245.5 crore", "$ 31 million", or '' when the headline has no amount. */
function amount(s) {
  s = String(s || '');
  let m = /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)\s*(crore|cr\b|lakh)/i.exec(s) || /([\d,]+(?:\.\d+)?)\s*(crore|cr\b)/i.exec(s);
  if (m) return `₹${m[1]} ${/lakh/i.test(m[2]) ? 'lakh' : 'crore'}`;
  m = /\$\s*([\d,]+(?:\.\d+)?)\s*(m\b|mn\b|million|b\b|bn\b|billion|k\b)?/i.exec(s);
  if (m && (m[2] || +m[1].replace(/,/g, '') >= 1000)) return `$${m[1]}${m[2] ? (/^b/i.test(m[2]) ? ' billion' : /^k/i.test(m[2]) ? 'K' : ' million') : ''}`;
  return '';
}
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Whether a headline is about this film: its whole title (at least 4 letters, or with a year/number), as words. */
function names(head, title) {
  const t = norm(title), h = ' ' + norm(head) + ' ';
  if (t.length < 4) return false;
  return h.includes(' ' + t + ' ');
}

function create(o) {
  // o.fetch(url) -> text; o.tmdb(path, params) -> JSON (or null without a key); o.log(msg)
  const cache = new Map();
  const cached = async (k, ms, fn) => { const c = cache.get(k); if (c && Date.now() - c.at < ms) return c.v;
    const v = await fn().catch(e => { if (c) return c.v; throw e; }); cache.set(k, { at: Date.now(), v }); return v; };

  async function feed(f) {
    return cached('feed:' + f.id, 30 * 60e3, async () => { try { return parse(await o.fetch(f.url), f); } catch (e) { o.log && o.log(`news feed ${f.name}: ${e.message}`); return []; } });
  }
  async function allNews() {
    const lists = await Promise.all(FEEDS.map(feed));
    // The same story from two feeds of one site (Koimoi's box office and its main feed) once.
    const seen = new Set(), out = [];
    for (const x of lists.flat().sort((a, b) => b.at - a.at)) { const k = x.link.replace(/[?#].*$/, ''); if (seen.has(k)) continue; seen.add(k); out.push(x); }
    return out;
  }

  /** tab: bollywood | hollywood | events | all */
  /** People named in a headline or its summary (the stars you follow): their names as given. */
  const starsIn = (x, people) => (people || []).filter(n => names(x.title + ' . ' + (x.summary || ''), n));
  // Trailers, release dates, first looks: the news about a star that is worth a message.
  const BIG = /\b(trailer|teaser|first look|release date|releas(es|ing) on|announc|poster|song launch|motion poster|wraps? (up )?shoot|begins? shoot)/i;
  async function news(tab, people) {
    const all = (await allNews()).map(x => { const st = starsIn(x, people); return st.length ? { ...x, stars: st } : x; }), week = Date.now() - 14 * DAY;
    if (tab === 'stars') return { items: all.filter(x => x.stars && (!x.at || x.at > week)).slice(0, 80), soon: [], sources: [...new Set(FEEDS.map(f => f.name))] };
    const pick = tab === 'events' ? all.filter(x => EVENT.test(x.title + ' ' + x.summary)) : tab === 'bollywood' || tab === 'hollywood' ? all.filter(x => x.kind === tab) : all;
    let soon = [];
    if (tab === 'events' && o.tmdb) soon = await upcoming().catch(() => []);
    return { items: pick.filter(x => !x.at || x.at > week).slice(0, 80), soon, sources: [...new Set(FEEDS.filter(f => tab === 'all' || tab === 'events' || f.kind === tab).map(f => f.name))] };
  }

  // Films coming to cinemas in the next two weeks, in India and the US (the Events tab).
  async function upcoming() {
    return cached('soon', 6 * 3600e3, async () => {
      const today = new Date().toISOString().slice(0, 10), to = new Date(Date.now() + 14 * DAY).toISOString().slice(0, 10), out = [], seen = new Set();
      for (const region of ['IN', 'US']) {
        const d = await o.tmdb('/discover/movie', { region, 'primary_release_date.gte': today, 'primary_release_date.lte': to, with_release_type: '2|3', sort_by: 'popularity.desc' });
        for (const v of ((d && d.results) || []).slice(0, 12)) if (!seen.has(v.id)) { seen.add(v.id); out.push({ tmdb: v.id, title: v.title, date: v.release_date, poster: v.poster_path ? 'https://image.tmdb.org/t/p/w342' + v.poster_path : '', region, lang: v.original_language }); }
      }
      return out.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    });
  }

  // One film's details with its release dates (the digital one is when it comes to streaming) and where it streams.
  const details = (id, ttl = 12 * 3600e3) => cached('m:' + id, ttl, () => o.tmdb('/movie/' + id, { append_to_response: 'release_dates,watch/providers' }));
  const LOGO = p => p ? 'https://image.tmdb.org/t/p/w92' + p : '';
  /** Where a film streams in a region (IN or US), and when it comes out at home ("digital" release), from TMDB. */
  function ottOf(m, R) {
    if (!m) return null;
    const rd = ((m.release_dates || {}).results || []).find(x => x.iso_3166_1 === R);
    const dig = ((rd && rd.release_dates) || []).filter(x => x.type === 4 && x.release_date).map(x => x.release_date.slice(0, 10)).sort()[0] || '';
    const wp = (((m['watch/providers'] || {}).results || {})[R]) || {};
    const pr = l => (l || []).slice(0, 6).map(x => ({ name: String(x.provider_name || '').slice(0, 60), logo: LOGO(x.logo_path) }));
    const streaming = pr([...(wp.flatrate || []), ...(wp.free || []), ...(wp.ads || [])]).filter((x, i, a) => a.findIndex(y => y.name === x.name) === i);
    return { digital: dig, streaming, rent: !!((wp.rent || []).length || (wp.buy || []).length), link: wp.link || '' };
  }
  /** Cinema films of the last four months that have just come to streaming in a region. */
  async function streamingNow(region) {
    const R = region === 'us' ? 'US' : 'IN';
    return cached('ott:' + R, 6 * 3600e3, async () => {
      if (!o.tmdb) return [];
      const from = new Date(Date.now() - 120 * DAY).toISOString().slice(0, 10);
      const d = await o.tmdb('/discover/movie', { region: R, watch_region: R, with_watch_monetization_types: 'flatrate|free|ads', with_release_type: '3', 'primary_release_date.gte': from, sort_by: 'popularity.desc', include_adult: 'false' });
      const l = ((d && d.results) || []).slice(0, 16).map(v => ({ tmdb: v.id, title: v.title, date: v.release_date || '', lang: v.original_language || '', poster: v.poster_path ? 'https://image.tmdb.org/t/p/w342' + v.poster_path : '' }));
      await Promise.all(l.map(async f => { try { f.ott = ottOf(await details(f.tmdb, 6 * 3600e3), R); } catch { f.ott = null; } }));
      return l.filter(f => f.ott && f.ott.streaming.length);
    });
  }
  /** Fresh streaming state of one film (the release tracker asks this). */
  async function film(id, region) { const R = region === 'us' ? 'US' : 'IN'; const m = await details(id, 6 * 3600e3); return m ? { title: m.title, ott: ottOf(m, R) } : null; }

  /** region: in | us. Films released in the last ~7 weeks that are in cinemas there, newest first, with their takings. */
  async function boxOffice(region) {
    const R = region === 'us' ? 'US' : 'IN';
    const films = await cached('box:' + R, 3 * 3600e3, async () => {
      if (!o.tmdb) return [];
      const since = Date.now() - 50 * DAY, out = [], seen = new Set();
      for (const page of [1, 2, 3]) {
        const d = await o.tmdb('/movie/now_playing', { region: R, page: String(page) });
        for (const v of (d && d.results) || []) {
          const t = Date.parse(v.release_date || ''); if (seen.has(v.id) || (t && t < since)) continue; seen.add(v.id);
          out.push({ tmdb: v.id, title: v.title, original: v.original_title !== v.title ? v.original_title : '', date: v.release_date || '', lang: v.original_language || '', poster: v.poster_path ? 'https://image.tmdb.org/t/p/w342' + v.poster_path : '', rating: v.vote_average > 0 ? Math.round(v.vote_average * 10) / 10 : 0, popularity: v.popularity || 0 });
        }
        if (!d || page >= (d.total_pages || 1)) break;
      }
      out.sort((a, b) => b.popularity - a.popularity);
      // Takings and budget, for the most watched ones.
      await Promise.all(out.slice(0, 24).map(async f => { try { const m = await details(f.tmdb); f.revenue = +m.revenue || 0; f.budget = +m.budget || 0; f.runtime = +m.runtime || 0; } catch {} }));
      return out.slice(0, 24);
    });
    // Where each film streams (or when it will), read again every 6 hours: that changes faster than the takings.
    await Promise.all(films.map(async f => { try { f.ott = ottOf(await details(f.tmdb, 6 * 3600e3), R); } catch { f.ott = null; } }));
    const news = await allNews(), boxNews = news.filter(x => x.box && (R === 'IN' ? x.kind === 'bollywood' : x.kind === 'hollywood'));
    const now = Date.now();
    const list = films.map(f => {
      const h = news.filter(x => x.box && (names(x.title, f.title) || (f.original && names(x.title, f.original)))).sort((a, b) => b.at - a.at);
      const withAmt = h.find(x => amount(x.title));
      const latest = withAmt || h[0];
      const day = f.date ? Math.floor((now - Date.parse(f.date)) / DAY) + 1 : 0;
      return { ...f, day: day > 0 ? day : 0, latest: latest ? { title: latest.title, link: latest.link, source: latest.source, at: latest.at, amount: amount(latest.title) } : null, mentions: h.length };
    });
    // Films with box-office news first (the ones people are talking about), then the rest by popularity.
    list.sort((a, b) => (b.latest ? 1 : 0) - (a.latest ? 1 : 0) || (b.latest && a.latest ? b.latest.at - a.latest.at : 0) || b.popularity - a.popularity);
    return { region: R, films: list, news: boxNews.slice(0, 30) };
  }

  return { news, boxOffice, upcoming, streamingNow, film, ottOf, starsIn, BIG, allNews, FEEDS };
}

module.exports = { create, parse, amount, names, FEEDS };
