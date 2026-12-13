'use strict';
// Where the intro and the end credits are in a movie or episode, so the app's player can offer "Skip intro" and
// "Next episode". Times are seconds into the title. Each media server says it its own way:
//  - Plex: Marker entries (type intro or credits) on the title, asked for with includeMarkers=1 (Plex finds them).
//  - Jellyfin 10.10 and newer: media segments (Intro, Outro, Recap; filled by a plugin such as Intro Skipper).
//  - Jellyfin with the older Intro Skipper plugin: its own IntroTimestamps answer.
//  - Emby: chapter marks (IntroStart, IntroEnd, CreditsStart).

const TICK = 1e7;
const clean = l => l.filter(m => m && m.end > m.start + 1 && m.start >= 0).map(m => ({ type: m.type, start: Math.round(m.start * 10) / 10, end: Math.round(m.end * 10) / 10 }))
  .sort((a, b) => a.start - b.start).slice(0, 8);

/** Plex: Metadata[0].Marker (milliseconds). */
function fromPlex(meta) {
  return clean(((meta && meta.Marker) || []).filter(x => ['intro', 'credits'].includes(x.type))
    .map(x => ({ type: x.type === 'intro' ? 'intro' : 'credits', start: (+x.startTimeOffset || 0) / 1000, end: (+x.endTimeOffset || 0) / 1000 })));
}

/** Jellyfin media segments (ticks). A recap is skipped like an intro. */
function fromSegments(d) {
  const kind = { intro: 'intro', recap: 'intro', outro: 'credits' };
  return clean(((d && (d.Items || d.items)) || (Array.isArray(d) ? d : [])).map(x => ({ type: kind[String(x.Type || x.type || '').toLowerCase()], start: (+x.StartTicks || 0) / TICK, end: (+x.EndTicks || 0) / TICK }))
    .filter(x => x.type));
}

/** The older Intro Skipper plugin: { Valid, IntroStart, IntroEnd } (seconds), or { Introduction: {...}, Credits: {...} }. */
function fromIntroSkipper(d) {
  if (!d) return [];
  const one = (x, type) => x && (x.Valid !== false) && +x.IntroEnd > 0 ? { type, start: +x.IntroStart || 0, end: +x.IntroEnd } : null;
  return clean([one(d.Introduction || (d.IntroEnd != null ? d : null), 'intro'), one(d.Credits, 'credits')]);
}

/** Emby chapters with MarkerType (ticks); credits run to the end of the title. */
function fromChapters(chapters, duration) {
  const l = Array.isArray(chapters) ? chapters : [], at = t => (+(l.find(c => c.MarkerType === t) || {}).StartPositionTicks || 0) / TICK;
  const out = [], is = at('IntroStart'), ie = at('IntroEnd'), cs = at('CreditsStart');
  if (ie > is) out.push({ type: 'intro', start: is, end: ie });
  if (cs > 0 && duration > cs) out.push({ type: 'credits', start: cs, end: duration });
  return clean(out);
}

module.exports = { fromPlex, fromSegments, fromIntroSkipper, fromChapters };
