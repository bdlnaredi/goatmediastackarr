'use strict';
// On the way to the library: for every movie, show, season and episode Sonarr and Radarr are busy with, where it is
// now: searching, waiting to download, downloading (how far), importing, stuck (with why), missing (aired, monitored,
// no file and nothing coming), or just arrived. Read from their queue, their running commands, the wanted list and
// the last day's history.

const SEARCH_CMDS = new Set(['EpisodeSearch', 'SeasonSearch', 'SeriesSearch', 'MissingEpisodeSearch', 'MoviesSearch', 'MissingMoviesSearch', 'CutoffUnmetEpisodeSearch', 'CutoffUnmetMoviesSearch']);
const STAGES = ['problem', 'importing', 'downloading', 'queued', 'searching', 'missing', 'done'];

/** One queue record: its stage, how far, how long, and what is wrong (if anything). */
function stageOfRecord(r) {
  const st = String(r.trackedDownloadState || ''), status = String(r.status || '').toLowerCase(), tds = String(r.trackedDownloadStatus || '').toLowerCase();
  const msgs = (r.statusMessages || []).flatMap(m => m.messages || [m.title]).filter(Boolean);
  const progress = r.size > 0 ? Math.max(0, Math.min(1, 1 - (r.sizeleft || 0) / r.size)) : 0;
  if (/fail/i.test(st) || status === 'failed' || tds === 'error' || (tds === 'warning' && (st === 'importBlocked' || msgs.length)))
    return { stage: 'problem', progress, problem: String(msgs[0] || r.errorMessage || 'Stuck: it needs a look').slice(0, 300) };
  if (/^import/i.test(st) || status === 'completed') return { stage: 'importing', progress: 1 };
  if (status === 'queued' || status === 'delay' || status === 'paused' || status === 'downloadclientunavailable') return { stage: 'queued', progress, why: status === 'paused' ? 'paused' : status === 'delay' ? 'waiting (delay profile)' : 'waiting its turn' };
  return { stage: 'downloading', progress, eta: String(r.timeleft || '').slice(0, 20) };
}

/** Running or waiting search commands: which shows, seasons, episodes and movies are being looked for. */
function searches(cmds) {
  const out = [];
  for (const c of cmds || []) {
    if (!SEARCH_CMDS.has(c.name) || !['queued', 'started'].includes(String(c.status || '').toLowerCase())) continue;
    const b = c.body || {};
    out.push({ name: c.name, seriesId: +b.seriesId || 0, season: b.seasonNumber != null ? +b.seasonNumber : null, episodeIds: (b.episodeIds || []).map(Number), movieIds: (b.movieIds || []).map(Number), all: /^Missing|^Cutoff/.test(c.name) });
  }
  return out;
}

const code = (s, e) => `S${String(s).padStart(2, '0')}E${String(e).padStart(2, '0')}`;
/** The worst (most needing attention) of two stages. */
const worse = (a, b) => STAGES.indexOf(a) <= STAGES.indexOf(b) ? a : b;

/** Episodes of one show grouped into a short line: "S02E03–E05, S03E01". */
function epLine(eps) {
  const l = [...new Map(eps.filter(e => e && e.s != null).map(e => [e.s * 1000 + e.e, e])).values()].sort((a, b) => a.s - b.s || a.e - b.e), out = [];
  for (let i = 0; i < l.length;) { let j = i; while (j + 1 < l.length && l[j + 1].s === l[i].s && l[j + 1].e === l[j].e + 1) j++;
    out.push(j > i ? `${code(l[i].s, l[i].e)}–E${String(l[j].e).padStart(2, '0')}` : code(l[i].s, l[i].e)); i = j + 1; }
  return out.length > 4 ? out.slice(0, 4).join(', ') + ` and ${out.length - 4} more` : out.join(', ');
}

module.exports = { stageOfRecord, searches, epLine, worse, code, STAGES, SEARCH_CMDS };
