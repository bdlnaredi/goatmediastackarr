// Preferred audio language (Settings → Download rules).
//
// Everything is downloaded in its own original language: a Korean film in Korean, a Hindi film in Hindi. A copy that
// only has a dubbed track is never taken. When you also want other languages (Hindi, say), a copy that has the
// original *and* those languages (dual or multi audio) is preferred, and an original-only copy is swapped for it when
// one turns up; or, if you choose, nothing is downloaded until such a copy exists.
//
// Radarr and Sonarr do the choosing, with custom formats scored in every quality profile. Both know a title's original
// language ("Original" in a Language condition), and both treat a release whose name gives no language as the
// original one. GoatMediaStackarr, Copyright (C) 2026 bdlnaredi, GPL-3.0-or-later. No dependencies.
'use strict';

// The languages offered, with the words release names use for them.
const LANGS = {
  English: 'english|eng', Hindi: 'hindi|hin', Tamil: 'tamil|tam', Telugu: 'telugu|tel', Malayalam: 'malayalam|mal', Kannada: 'kannada|kan',
  Bengali: 'bengali|bangla|ben', Marathi: 'marathi|mar', Punjabi: 'punjabi|pan', Gujarati: 'gujarati|guj', Urdu: 'urdu|urd',
  Spanish: 'spanish|espanol|español|spa|castellano|latino', French: 'french|fre|vff|vf2|truefrench', German: 'german|ger|deutsch',
  Italian: 'italian|ita', Portuguese: 'portuguese|dublado|por', Russian: 'russian|rus', Japanese: 'japanese|jpn|jap', Korean: 'korean|kor',
  Chinese: 'chinese|mandarin|cantonese|chi', Arabic: 'arabic|ara', Turkish: 'turkish|tur', Polish: 'polish|pol', Dutch: 'dutch', Thai: 'thai',
  Indonesian: 'indonesian|ind', Vietnamese: 'vietnamese|vie',
};
// Names that say the copy has several sound tracks (the original among them).
const MULTI = 'dual[ ._-]?audio|multi[ ._-]?audio|\\bmulti\\b|\\bdual\\b';
const word = l => `\\b(${LANGS[l]})\\b`;
const TAG = ' (GoatMediaStackarr)';
const NAMES = { orig: 'Sound: original language' + TAG, dub: 'Sound: dubbed only' + TAG, also: l => `Sound: also ${l}${TAG}`, without: l => `Sound: without ${l}${TAG}` };
const SCORE = { orig: 1000, also: 100, block: -10000 };

/** The saved settings, cleaned: { on, extra: ['Hindi','English'], wait, applied }. On unless turned off. */
function clean(b = {}, o = {}) {
  const pick = Array.isArray(b.extra) ? b.extra : Array.isArray(o.extra) ? o.extra : [];
  const extra = [...new Set(pick.map(String).filter(l => LANGS[l]))].slice(0, 4);
  const flag = (k, d) => k in b ? !!b[k] : k in o ? !!o[k] : d;
  return { on: flag('on', true), extra, wait: flag('wait', false), applied: o.applied || null };
}

/** What a title gets, in words: "Korean + Hindi (dual audio)". [orig] is the title's original language. */
function want(orig, p) {
  const all = [orig, ...(p.extra || []).filter(l => l !== orig)];
  return all.length === 1 ? all[0] : all.join(' + ') + (all.length === 2 ? ' (dual audio)' : ' (multi audio)');
}

/** One release in interactive search: does it have the original language and every extra one?
 *  { full: has them all, orig: has the original, dub: only dubbed tracks }. [orig] may be unknown (''). */
function judge(rel, p, orig) {
  const title = String(rel.title || ''), langs = (rel.langs || []).map(x => String(x).toLowerCase());
  const has = l => langs.includes(l.toLowerCase()) || new RegExp(word(l), 'i').test(title);
  const multi = new RegExp(MULTI, 'i').test(title);
  // A name with no language in it is the original one, as Radarr and Sonarr take it.
  const none = !Object.keys(LANGS).some(l => new RegExp(word(l), 'i').test(title)) && !langs.filter(x => x !== 'unknown').length;
  const o = !orig ? true : has(orig) || multi || none;
  const extra = (p.extra || []).filter(l => l !== orig);
  return { orig: o, dub: !o, full: o && extra.every(has), missing: extra.filter(l => !has(l)) };
}

/** Sets up one Radarr or Sonarr. api(path, opt) calls it. Returns what was done, in words. */
async function apply(type, api, p) {
  const done = [];
  const langs = await api('/api/v3/language').catch(() => []);
  const idOf = l => ((Array.isArray(langs) ? langs : []).find(x => String(x.name).toLowerCase() === l.toLowerCase()) || {}).id;
  const original = idOf('Original') != null ? idOf('Original') : -2;
  const all = await api('/api/v3/customformat');
  const list = Array.isArray(all) ? all : [];
  // Ours from before (also the older "Audio: Hindi" ones) are replaced.
  const old = list.filter(f => String(f.name).endsWith(TAG));
  const lang = (id, negate = false, required = false) => ({ name: 'Language', implementation: 'LanguageSpecification', negate, required, fields: [{ name: 'value', value: id }, { name: 'exceptLanguage', value: false }] });
  const named = (re, negate = false, required = false) => ({ name: 'Name', implementation: 'ReleaseTitleSpecification', negate, required, fields: [{ name: 'value', value: re }] });
  const formats = !p.on ? [] : [
    { name: NAMES.orig, score: SCORE.orig, specs: [lang(original), named(MULTI)] },
    // Neither the original language nor a dual/multi name: a dubbed copy, never taken.
    { name: NAMES.dub, score: SCORE.block, specs: [lang(original, true, true), named(MULTI, true, true)] },
  ];
  for (const l of p.on ? p.extra : []) {
    const id = idOf(l), specs = [named(word(l))]; if (id != null) specs.unshift(lang(id));
    formats.push({ name: NAMES.also(l), score: SCORE.also, specs });
    // "Wait for a copy with every language": one without this language is turned away (unless it is the original,
    // which the release then has anyway).
    if (p.wait) {
      const w = [named(word(l), true, true)]; if (id != null) w.unshift(lang(id, true, true));
      formats.push({ name: NAMES.without(l), score: SCORE.block, specs: w });
    }
  }
  const ids = {};
  for (const f of formats) {
    const cur = old.find(x => x.name === f.name), body = { name: f.name, includeCustomFormatWhenRenaming: false, specifications: f.specs };
    const r = cur ? await api('/api/v3/customformat/' + cur.id, { method: 'PUT', body: JSON.stringify({ ...body, id: cur.id }) })
      : await api('/api/v3/customformat', { method: 'POST', body: JSON.stringify(body) });
    ids[f.name] = (r && r.id) || (cur && cur.id); done.push((cur ? 'updated ' : 'added ') + f.name.replace(TAG, ''));
  }
  const keep = new Set(formats.map(f => f.name)), gone = old.filter(f => !keep.has(f.name));
  const top = SCORE.orig + SCORE.also * p.extra.length;
  const profiles = await api('/api/v3/qualityprofile');
  for (const q of Array.isArray(profiles) ? profiles : []) {
    const items = (q.formatItems || []).filter(x => !old.some(f => f.id === x.format) && !Object.values(ids).includes(x.format));
    for (const f of formats) if (ids[f.name]) items.push({ format: ids[f.name], name: f.name, score: f.score });
    // Better copies (one with every language) replace the one there; anything scored below 0 (a dubbed copy) is not taken.
    const nq = { ...q, formatItems: items };
    if (p.on) {
      Object.assign(nq, { upgradeAllowed: true, cutoffFormatScore: Math.max(+q.cutoffFormatScore || 0, top), minFormatScore: Math.max(0, +q.minFormatScore || 0) });
      // Radarr's own profile language would turn away a dual-audio copy of a film in another language: the scores decide.
      if (type === 'radarr' && q.language && q.language.name !== 'Any') nq.language = { id: -1, name: 'Any' };
    }
    await api('/api/v3/qualityprofile/' + q.id, { method: 'PUT', body: JSON.stringify(nq) });
    done.push('scored in ' + q.name);
  }
  for (const f of gone) { await api('/api/v3/customformat/' + f.id, { method: 'DELETE' }).catch(() => {}); done.push('removed ' + f.name.replace(TAG, '')); }
  return { done, top };
}

module.exports = { LANGS: Object.keys(LANGS), clean, want, judge, apply, NAMES, SCORE };
