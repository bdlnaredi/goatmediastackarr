// NZBGet as a usenet app, answering like SABnzbd's API ("mode=queue", "mode=history"…) so every page that shows
// SABnzbd shows NZBGet unchanged. NZBGet's JSON-RPC (/jsonrpc), signed in with its control username and password.
'use strict';

const plain = msg => Object.assign(new Error(msg), { plain: true });
const base = s => String(s.url || '').replace(/\/+$/, '').replace(/\/jsonrpc$/, '');
const why = e => (e && e.cause && (e.cause.code || e.cause.message)) || (e && e.message) || 'failed';
const MB = 1024 * 1024;
const fmt = b => { b = +b || 0; return b >= 1024 ** 3 ? (b / 1024 ** 3).toFixed(1) + ' GB' : b >= MB ? (b / MB).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB'; };
const hms = s => { s = Math.max(0, Math.round(+s || 0)); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
// NZBGet sends big numbers as two halves (Lo/Hi) next to a rounded MB value.
const big = (x, k) => x[k + 'Lo'] != null ? (+x[k + 'Hi'] || 0) * 4294967296 + (+x[k + 'Lo'] >>> 0) : (+x[k + 'MB'] || 0) * MB;

function nzbget(s) {
  let n = 0;
  async function call(method, ...params) {
    let r;
    const auth = s.user || s.pass ? { Authorization: 'Basic ' + Buffer.from(`${s.user || ''}:${s.pass || ''}`).toString('base64') } : {};
    try { r = await fetch(base(s) + '/jsonrpc', { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ method, params, id: ++n }), signal: AbortSignal.timeout(20000) }); }
    catch (e) { throw plain(`Could not reach NZBGet at ${base(s)} (${why(e)}).`); }
    if (r.status === 401) throw plain('NZBGet refused the username or password (its ControlUsername and ControlPassword).');
    if (!r.ok) throw plain(`NZBGet answered ${r.status}. Use the address you open NZBGet with (like http://192.168.1.10:6789).`);
    const j = await r.json().catch(() => { throw plain('NZBGet sent something that is not its answer. Check the address.'); });
    if (j.error) throw plain('NZBGet said: ' + String(j.error.message || j.error).slice(0, 200));
    return j.result;
  }
  const statusOf = g => {
    const st = String(g.Status || '');
    if (/PAUSED/.test(st)) return 'Paused';
    if (/QUEUED/.test(st)) return 'Queued';
    if (/FETCHING|DOWNLOADING/.test(st)) return 'Downloading';
    if (/PP_|LOADING|VERIFYING|REPAIRING|UNPACKING|MOVING|EXECUTING|RENAMING/.test(st)) return 'Extracting';
    return st ? st[0] + st.slice(1).toLowerCase() : 'Queued';
  };
  const histStatus = h => /^SUCCESS/.test(h.Status || '') ? 'Completed' : /^(FAILURE|WARNING|DELETED)/.test(h.Status || '') ? 'Failed' : String(h.Status || '');
  return {
    async test() { return { version: String(await call('version')) }; },
    /** The SABnzbd API call [q] ("mode=queue&limit=5"), answered from NZBGet. */
    async sab(q) {
      const a = new URLSearchParams(q), mode = a.get('mode') || '';
      if (mode === 'version') return { version: String(await call('version')) };
      if (mode === 'queue') {
        const [st, groups] = await Promise.all([call('status'), call('listgroups', 0)]);
        const left = big(st, 'RemainingSize'), rate = +st.DownloadRate || 0, lim = +(a.get('limit') || 0) || groups.length;
        return { queue: { paused: !!st.DownloadPaused, status: st.DownloadPaused ? 'Paused' : rate > 0 ? 'Downloading' : 'Idle', kbpersec: String(rate / 1024), sizeleft: fmt(left),
          timeleft: rate > 0 ? hms(left / rate) : '0:00:00', noofslots: groups.length, noofslots_total: groups.length,
          slots: groups.slice(0, lim).map(g => { const size = big(g, 'FileSize'), rem = big(g, 'RemainingSize');
            return { nzo_id: String(g.NZBID), filename: g.NZBName, cat: g.Category || '', percentage: size ? String(Math.round((1 - rem / size) * 100)) : '0', size: fmt(size), sizeleft: fmt(rem),
              status: statusOf(g), timeleft: rate > 0 ? hms(rem / rate) : '0:00:00' }; }) } };
      }
      if (mode === 'history' && a.get('name') === 'delete') { await call('editqueue', 'HistoryDelete', '', [+a.get('value')]); return { status: true }; }
      if (mode === 'history') {
        const l = (await call('history', false)) || [], lim = +(a.get('limit') || 0) || l.length;
        return { history: { slots: l.slice(0, lim).map(h => ({ nzo_id: String(h.NZBID), name: h.Name, size: fmt(big(h, 'FileSize')), bytes: big(h, 'FileSize'), status: histStatus(h),
          fail_message: /^SUCCESS/.test(h.Status || '') ? '' : String(h.Status || '').replace('/', ': ').toLowerCase(), category: h.Category || '', completed: +h.HistoryTime || 0 })) } };
      }
      if (mode === 'retry') { await call('editqueue', 'HistoryRedownload', '', [+a.get('value')]); return { status: true }; }
      if (mode === 'pause') { await call('pausedownload'); return { status: true }; }
      if (mode === 'resume') { await call('resumedownload'); return { status: true }; }
      if (mode === 'warnings') {
        const l = (await call('log', 0, 100)) || [];
        return { warnings: l.filter(x => x.Kind === 'WARNING' || x.Kind === 'ERROR').slice(-20).map(x => ({ text: x.Text, type: x.Kind, time: +x.Time || 0 })) };
      }
      if (mode === 'server_stats') {
        // Per server, the bytes of each day (NZBGet keeps them per volume: day number since 1970 and the bytes of each).
        const vols = (await call('servervolumes').catch(() => [])) || [], servers = {};
        for (const v of vols) {
          if (!v.ServerID) continue;   // 0 is all servers together
          const daily = {}, first = +v.FirstDay || 0;
          (v.BytesPerDays || []).forEach((d, i) => { const b = big(d, 'Size'); if (b) daily[new Date((first + i) * 864e5 + 432e5).toISOString().slice(0, 10)] = b; });
          servers['server' + v.ServerID] = { total: big(v, 'TotalSize'), daily };
        }
        return { servers };
      }
      if (mode === 'get_config' && a.get('section') === 'servers') {
        const cfg = (await call('config')) || [], get = k => (cfg.find(x => x.Name === k) || {}).Value;
        const servers = [];
        for (let i = 1; i < 100 && get(`Server${i}.Host`) != null; i++) servers.push({ name: get(`Server${i}.Name`) || `Server${i}`, displayname: get(`Server${i}.Name`) || get(`Server${i}.Host`),
          host: get(`Server${i}.Host`), port: +get(`Server${i}.Port`) || 0, ssl: get(`Server${i}.Encryption`) === 'yes' ? 1 : 0, username: get(`Server${i}.Username`) || '', password: get(`Server${i}.Password`) ? '***' : '',
          connections: +get(`Server${i}.Connections`) || 0, enable: get(`Server${i}.Active`) === 'no' ? 0 : 1, priority: +get(`Server${i}.Level`) || 0 });
        return { config: { servers } };
      }
      throw plain('Change news servers in NZBGet\'s own page (Settings, News-servers).');
    },
    /** Adds an NZB by its address, or a file's contents. */
    async add({ url, buf, name, category = '' }) {
      const id = await call('append', name || (url ? '' : 'upload.nzb'), url || buf.toString('base64'), category, 0, false, false, '', 0, 'SCORE', []);
      if (!(+id > 0)) throw plain('NZBGet did not take it.');
    },
  };
}

module.exports = { nzbget, fmt, hms };
