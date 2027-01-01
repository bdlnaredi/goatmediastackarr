// Requests from Telegram and Discord. People link their chat account to their GoatMediaStackarr profile once
// (a code from Account), then ask for a movie or show by name, pick it from the posters, and hear in the chat when it
// is ready. Everything a chat asks for goes through the same API, with the same rights, limits and approval, as the
// web page. GoatMediaStackarr, Copyright (C) 2026 bdlnaredi, GPL-3.0-or-later. No dependencies (Node 22's fetch and WebSocket).
'use strict';

// o.cfg()                  -> { telegram: { token }, discord: { token } }
// o.userFor(kind, chatId)  -> the linked profile, or null
// o.link(kind, chatId, code, name) -> the profile the code belongs to (and links it), or null
// o.api(user, method, path, body) -> { status, data }, as that profile
// o.log(text)
// o.autoLink(kind, chatId) -> a profile found for this chat by itself (Membarr's list of who it invited), or null
// o.status()               -> a short text: is the media server up, how many watch now, what downloads
// o.server()               -> { channels: { welcome, news, status, requests, reports }, site, roles: [names] } (Discord server set-up)
const PROBLEMS = [['video', 'Will not play, or the picture is bad'], ['audio', 'No sound, or the wrong language'], ['subs', 'Subtitles missing or wrong'],
  ['wrong', 'Wrong movie or episode'], ['missing', 'Episodes missing'], ['other', 'Something else']];
function create(o) {
  const picks = new Map();   // what a search offered, so a tap on "Request" knows the title, year and poster
  const remember = x => { const k = x.mediaType + ':' + x.id; picks.set(k, x); if (picks.size > 500) picks.delete(picks.keys().next().value); return k; };
  const HELP = 'Send the name of a movie or show (or /request name) and pick it from the list. /requests shows yours. /report says something does not play right, /reports shows yours. /suggest picks something for tonight (/suggest funny movie, /suggest family). /status: is the server up. /link CODE links this chat to your GoatMediaStackarr profile (the code is under Account → Chat apps).';
  const userOf = async (kind, chatId) => o.userFor(kind, chatId) || (o.autoLink ? await o.autoLink(kind, chatId) : null);
  const STAT = { 2: 'requested', 3: 'being downloaded', 4: 'partly in the library', 5: 'in the library' };

  // One message from a chat: what to answer. { text, items?: [{ key, title, year, poster, overview, can, note }] }
  async function talk(kind, chatId, name, text) {
    text = String(text || '').trim();
    const cmd = (text.match(/^\/(\w+)(?:@\w+)?\s*(.*)$/s) || []).slice(1);
    if (cmd[0] === 'start' || cmd[0] === 'help') return { text: 'Hi! ' + HELP };
    if (cmd[0] === 'link') {
      const u = await o.link(kind, chatId, cmd[1].trim(), name);
      return { text: u ? `Linked to ${u.name}. ${HELP}` : 'That code is not right or too old. Get a new one under Account → Chat apps.' };
    }
    if (cmd[0] === 'status') return { text: o.status ? await o.status() : 'No status here.' };
    const u = await userOf(kind, chatId);
    if (!u) return { text: 'This chat is not linked yet. Sign in to GoatMediaStackarr once with your Plex account (the email you were invited with) and try again, or open Account → Chat apps there, get a code and send /link CODE here.' };
    if (cmd[0] === 'report') {
      // "/report kind|title|details" (Discord fills it from the command's boxes; Telegram: /report title: what is wrong)
      let [pk, title, det] = cmd[1].includes('|') ? cmd[1].split('|') : ['other', ...cmd[1].split(/:\s*/)];
      title = String(title || '').trim(); det = String(det || '').trim();
      if (!title) return { text: 'Say what it is and what is wrong, like: /report Inception: no sound' };
      const lab = (PROBLEMS.find(x => x[0] === pk) || PROBLEMS[5])[1];
      const r = await o.api(u, 'POST', '/api/reports', { title, text: lab + (det ? ': ' + det : '') });
      return { text: r.status === 200 ? `Thanks, reported: ${title} (${lab.toLowerCase()}). You will hear here when it is fixed.` : (r.data.error || 'Could not send it.') };
    }
    if (cmd[0] === 'suggest') {
      // "/suggest kind|mood|family" (Discord fills it from its boxes; Telegram: /suggest, /suggest funny movie, /suggest family)
      let [kind, mood, fam] = cmd[1].includes('|') ? cmd[1].split('|') : ['', '', ''];
      if (!cmd[1].includes('|')) { const w = cmd[1].toLowerCase(); kind = /\bmovie|film\b/.test(w) ? 'movie' : /\bshow|series|tv\b/.test(w) ? 'tv' : ''; mood = (w.match(/\b(funny|exciting|scary|feelgood|thoughtful|mindbending)\b/) || [])[1] || ''; fam = /\b(family|everyone|all|kids)\b/.test(w) ? '1' : ''; }
      const q = new URLSearchParams({ kind: ['movie', 'tv'].includes(kind) ? kind : 'any', mood: mood || '', family: fam === '1' || fam === 'true' ? '1' : '' });
      const r = await o.api(u, 'GET', '/api/surprise?' + q);
      if (r.status !== 200) return { text: r.data.error || 'Nothing to suggest right now.' };
      const l = r.data.picks || []; if (!l.length) return { text: 'Nothing fits that. Try another mood, or leave the mood out.' };
      const x = l[Math.floor(Math.random() * l.length)];
      const bits = [x.year, x.runtime ? (x.tv ? x.runtime + ' min an episode' : Math.floor(x.runtime / 60) + 'h ' + (x.runtime % 60) + 'm') : '', x.cert, (x.genres || []).slice(0, 3).join(', ')].filter(Boolean).join(' · ');
      return { text: `How about **${x.title}**${bits ? ` (${bits})` : ''}?${x.overview ? '\n' + String(x.overview).slice(0, 300) : ''}${q.get('family') ? '\nGood for everyone.' : ''}`,
        embed: { title: String(x.title).slice(0, 240), description: [bits, String(x.overview || '').slice(0, 500)].filter(Boolean).join('\n\n'), color: 0xf5b942, ...(/^https:\/\//.test(x.poster || '') ? { thumbnail: { url: x.poster } } : {}), footer: { text: q.get('family') ? 'Good for everyone · on our Plex' : 'On our Plex' } },
        again: 'sg|' + [q.get('kind'), q.get('mood'), q.get('family')].join('|') };
    }
    if (cmd[0] === 'reports') {
      const r = await o.api(u, 'GET', '/api/reports');
      if (r.status !== 200) return { text: r.data.error || 'Could not get your reports.' };
      const l = r.data.filter(x => x.uid === u.id).slice(0, 8);
      return { text: l.length ? 'Your latest problem reports:\n' + l.map(x => `• ${x.title}: ${x.status === 'open' ? 'being looked at' : 'fixed'}`).join('\n') : 'You have not reported anything.' };
    }
    if (cmd[0] === 'requests' || cmd[0] === 'status') {
      const r = await o.api(u, 'GET', '/api/requests');
      if (r.status !== 200) return { text: r.data.error || 'Could not get your requests.' };
      const l = r.data.filter(x => x.uid === u.id).slice(0, 8);
      const st = { pending: 'waiting for approval', approved: 'approved', searching: 'looking for a download', downloading: 'downloading', importing: 'copying to the library', library: 'in the library', available: 'ready to watch', declined: 'declined', failed: 'download failed', partial: 'partly ready' };
      return { text: l.length ? 'Your latest requests:\n' + l.map(x => `• ${x.title}${x.year ? ' (' + x.year + ')' : ''}: ${st[x.stage || x.status] || x.stage || x.status}`).join('\n') : 'You have not asked for anything yet.' };
    }
    const q = cmd[0] === 'request' || cmd[0] === 'r' ? cmd[1] : cmd.length ? '' : text;
    if (!q) return { text: HELP };
    const sv = await o.api(u, 'GET', '/api/services'), seerr = sv.status === 200 && sv.data.find(x => x.type === 'seerr');
    if (!seerr) return { text: 'Asking for things needs Seerr, and your profile cannot use it.' };
    const r = await o.api(u, 'GET', `/api/seerr/search?sid=${encodeURIComponent(seerr.id)}&term=${encodeURIComponent(q.slice(0, 100))}`);
    if (r.status !== 200) return { text: r.data.error || 'Search failed.' };
    const items = r.data.slice(0, 5).map(x => ({ key: remember({ ...x, sid: seerr.id }), title: x.title, year: x.year, poster: x.poster, overview: String(x.overview || '').slice(0, 220),
      kind: x.mediaType === 'tv' ? 'Show' : 'Movie', can: !x.status || x.status === 1, note: STAT[x.status] || '' }));
    return items.length ? { text: `Found ${items.length} for "${q}":`, items } : { text: `Nothing found for "${q}".` };
  }
  // A tap on "Request".
  // "Keep it" on a title leaving soon (the weekly digest's buttons).
  async function keep(kind, chatId, key) {
    const u = await userOf(kind, chatId); if (!u) return 'Link your Discord first: sign in to GoatMediaStackarr once with Plex, then try again.';
    const r = await o.api(u, 'POST', '/api/leaving/keep', { key }); return r.status === 200 ? 'Kept! It will not be removed.' : (r.data.error || 'Could not keep it.');
  }
  async function ask(kind, chatId, key) {
    const u = await userOf(kind, chatId); if (!u) return 'This chat is not linked yet.';
    const x = picks.get(key); if (!x) return 'That list is too old; search again.';
    const r = await o.api(u, 'POST', '/api/requests', { sid: x.sid, mediaType: x.mediaType, mediaId: x.id, title: x.title, year: x.year, poster: x.poster, via: kind });
    if (r.status !== 200) return r.data.error || 'Could not ask for it.';
    return r.data.status === 'pending' ? `Asked for ${x.title}. An admin needs to approve it; you will hear here.` : `Asked for ${x.title}. You will hear here when it is ready to watch.`;
  }

  // ---------- Telegram: long polling, so it works behind a home router without opening any port ----------
  const TG = () => (process.env.TELEGRAM_API || 'https://api.telegram.org').replace(/\/+$/, '');
  let tg = { token: '', stop: true, off: 0 };
  const tgCall = async (token, method, body, ms = 20000) => {
    const r = await fetch(`${TG()}/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(ms) });
    const d = await r.json().catch(() => ({})); if (!d.ok) throw new Error(d.description || 'Telegram said no (' + r.status + ')'); return d.result;
  };
  async function tgReply(token, chat, out) {
    await tgCall(token, 'sendMessage', { chat_id: chat, text: out.text });
    for (const it of out.items || []) {
      const caption = `${it.title}${it.year ? ' (' + it.year + ')' : ''} · ${it.kind}${it.note ? '\nAlready ' + it.note + '.' : ''}${it.overview ? '\n\n' + it.overview : ''}`.slice(0, 1000);
      const kb = it.can ? { reply_markup: { inline_keyboard: [[{ text: 'Request ' + it.title.slice(0, 40), callback_data: 'rq|' + it.key }]] } } : {};
      if (it.poster) await tgCall(token, 'sendPhoto', { chat_id: chat, photo: it.poster, caption, ...kb }).catch(() => tgCall(token, 'sendMessage', { chat_id: chat, text: caption, ...kb }));
      else await tgCall(token, 'sendMessage', { chat_id: chat, text: caption, ...kb });
    }
  }
  async function tgLoop(me) {
    while (!me.stop) {
      let ups;
      try { ups = await tgCall(me.token, 'getUpdates', { offset: me.off, timeout: +process.env.TELEGRAM_POLL_S || 50, allowed_updates: ['message', 'callback_query'] }, 70000); }
      catch (e) { if (!me.stop) { me.error = e.message; await new Promise(r => setTimeout(r, +process.env.BOT_RETRY_MS || 15000)); } continue; }
      me.error = ''; me.ok = Date.now();
      for (const up of ups || []) {
        me.off = up.update_id + 1;
        try {
          if (up.message && up.message.text && up.message.chat && up.message.chat.type === 'private') {
            const m = up.message; await tgReply(me.token, m.chat.id, await talk('telegram', String(m.chat.id), (m.from || {}).first_name || '', m.text));
          } else if (up.callback_query) {
            const c = up.callback_query, chat = String(((c.message || {}).chat || {}).id || (c.from || {}).id);
            const key = String(c.data || '').replace(/^rq\|/, ''), txt = await ask('telegram', chat, key);
            await tgCall(me.token, 'answerCallbackQuery', { callback_query_id: c.id, text: txt.slice(0, 190) }).catch(() => {});
            await tgCall(me.token, 'sendMessage', { chat_id: chat, text: txt });
          }
        } catch (e) { o.log('Telegram: ' + e.message); }
      }
    }
  }

  // ---------- Discord: the Gateway (no public address needed) and slash commands with buttons ----------
  const DC = () => (process.env.DISCORD_API || 'https://discord.com/api/v10').replace(/\/+$/, '');
  let dc = { token: '', stop: true };
  const dcCall = async (token, method, path, body) => {
    const r = await fetch(DC() + path, { method, headers: { Authorization: 'Bot ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.message || 'Discord said no (' + r.status + ')'); return d;
  };
  const dcMessage = out => out.embed ? { content: '', flags: 64, embeds: [out.embed], components: out.again ? [{ type: 1, components: [{ type: 2, style: 2, label: 'Something else', custom_id: out.again.slice(0, 100) }] }] : [] } : ({ content: out.text.slice(0, 1900), flags: 64,
    embeds: (out.items || []).map((it, i) => ({ title: `${i + 1}. ${it.title}${it.year ? ' (' + it.year + ')' : ''}`.slice(0, 250), description: (`${it.kind}${it.note ? ' · already ' + it.note : ''}\n${it.overview}`).slice(0, 400), ...(it.poster ? { thumbnail: { url: it.poster } } : {}) })),
    components: (out.items || []).some(it => it.can) ? [{ type: 1, components: (out.items || []).map((it, i) => it.can ? { type: 2, style: 1, label: `${i + 1}. ${it.title}`.slice(0, 80), custom_id: 'rq|' + it.key } : null).filter(Boolean).slice(0, 5) }] : [] });
  const COMMANDS = [
    { name: 'request', description: 'Ask for a movie or show', options: [{ type: 3, name: 'title', description: 'What to look for', required: true }] },
    { name: 'requests', description: 'Your latest requests' },
    { name: 'report', description: 'Something does not play right', options: [{ type: 3, name: 'title', description: 'The movie or show (and episode)', required: true },
      { type: 3, name: 'problem', description: 'What is wrong', required: true, choices: PROBLEMS.map(([value, name]) => ({ name, value })) },
      { type: 3, name: 'details', description: 'Anything that helps (optional)', required: false }] },
    { name: 'reports', description: 'Your latest problem reports' },
    { name: 'suggest', description: 'Something to watch tonight, from our Plex', options: [
      { type: 3, name: 'kind', description: 'Movie or show', required: false, choices: [{ name: 'Movie', value: 'movie' }, { name: 'Show', value: 'tv' }] },
      { type: 3, name: 'mood', description: 'In the mood for', required: false, choices: [['Funny', 'funny'], ['Exciting', 'exciting'], ['Scary', 'scary'], ['Feel-good', 'feelgood'], ['Thoughtful', 'thoughtful'], ['Mind-bending', 'mindbending']].map(([name, value]) => ({ name, value })) },
      { type: 5, name: 'family', description: 'Something the whole family can watch together', required: false }] },
    { name: 'status', description: 'Is the server up, and what is going on' },
    { name: 'help', description: 'What this bot can do' },
    { name: 'link', description: 'Link Discord to your GoatMediaStackarr profile', options: [{ type: 3, name: 'code', description: 'The code from Account → Chat apps', required: true }] }];
  // What the bot needs in a server: see channels, send, embed, read history, pin, and make the channels and their
  // permissions for "Set up my Discord server".
  const PERMS = String(1024 + 2048 + 16384 + 65536 + 8192 + 16 + 268435456);
  async function dcInteraction(me, it) {
    const who = String(((it.member || {}).user || it.user || {}).id || ''), name = ((it.member || {}).user || it.user || {}).username || '';
    await dcCall(me.token, 'POST', `/interactions/${it.id}/${it.token}/callback`, { type: it.type === 3 ? 5 : 5, data: { flags: 64 } });
    let msg;
    try {
      if (it.type === 2) { const d = it.data || {}, op = Object.fromEntries((d.options || []).map(x => [x.name, String(x.value == null ? '' : x.value).replace(/\|/g, '/')])), opt = op.title || op.code || String(((d.options || [])[0] || {}).value || '');
        const line = d.name === 'request' ? '/request ' + opt : d.name === 'link' ? '/link ' + opt : d.name === 'report' ? `/report ${op.problem || 'other'}|${op.title || ''}|${op.details || ''}`
          : d.name === 'suggest' ? `/suggest ${op.kind || ''}|${op.mood || ''}|${op.family === 'true' ? '1' : ''}` : '/' + (['requests', 'reports', 'status', 'help'].includes(d.name) ? d.name : 'help');
        msg = dcMessage(await talk('discord', who, name, line)); }
      else if (it.type === 3) { const cid = String((it.data || {}).custom_id || '');
        if (cid.startsWith('sg|')) msg = dcMessage(await talk('discord', who, name, '/suggest ' + cid.slice(3)));
        else if (cid.startsWith('kp|')) msg = { content: await keep('discord', who, cid.slice(3)), flags: 64 };
        else msg = { content: await ask('discord', who, cid.replace(/^rq\|/, '')), flags: 64 }; }
    } catch (e) { msg = { content: 'Something went wrong: ' + e.message, flags: 64 }; }
    if (msg) await dcCall(me.token, 'PATCH', `/webhooks/${it.application_id}/${it.token}/messages/@original`, msg);
  }
  function dcConnect(me) {
    if (me.stop || typeof WebSocket !== 'function') return;
    let hb = null, seq = null;
    const ws = new WebSocket(process.env.DISCORD_GATEWAY || 'wss://gateway.discord.gg/?v=10&encoding=json'); me.ws = ws;
    ws.onmessage = async ev => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.s != null) seq = m.s;
      if (m.op === 10) {
        hb = setInterval(() => { try { ws.send(JSON.stringify({ op: 1, d: seq })); } catch {} }, m.d.heartbeat_interval);
        ws.send(JSON.stringify({ op: 2, d: { token: me.token, intents: 0, properties: { os: 'linux', browser: 'GoatMediaStackarr', device: 'GoatMediaStackarr' } } }));
      } else if (m.op === 1) ws.send(JSON.stringify({ op: 1, d: seq }));
      else if (m.op === 0 && m.t === 'READY') {
        me.error = ''; me.ok = Date.now(); me.wait = 0; me.app = m.d.application && m.d.application.id; me.name = (m.d.user || {}).username || '';
        try { await dcCall(me.token, 'PUT', `/applications/${me.app}/commands`, COMMANDS); } catch (e) { me.error = 'Could not add the commands: ' + e.message; }
      } else if (m.op === 0 && m.t === 'INTERACTION_CREATE') dcInteraction(me, m.d).catch(e => o.log('Discord: ' + e.message));
      else if (m.op === 9 || m.op === 7) { try { ws.close(); } catch {} }
    };
    // Each new try waits longer (15 s doubling up to 30 minutes, back to 15 s once it is in): Discord resets a bot's token
    // after about 1000 log-ins in a short time. A wrong token or a code that will not get better stops it.
    ws.onclose = ev => { clearInterval(hb); const c = ev && ev.code;
      if ([4004, 4010, 4011, 4012, 4013, 4014].includes(c)) { me.error = c === 4004 ? 'Discord did not accept the bot token.' : 'Discord closed the connection (' + c + ').'; me.stop = true; return; }
      if (me.stop) return; const base = +process.env.BOT_RETRY_MS || 15000; me.wait = Math.min(1800000, me.wait ? me.wait * 2 : base);
      setTimeout(() => dcConnect(me), me.wait); };
    ws.onerror = () => { me.error = me.error || 'Could not reach Discord.'; };
  }

  /** Starts, restarts or stops each bot to match the saved settings. */
  function sync() {
    const c = o.cfg() || {}, t = (c.telegram || {}).token || '', d = (c.discord || {}).token || '';
    if (t !== tg.token) { tg.stop = true; tg = { token: t, stop: !t, off: 0 }; if (t) tgLoop(tg).catch(e => o.log('Telegram stopped: ' + e.message)); }
    if (d !== dc.token) { dc.stop = true; try { dc.ws && dc.ws.close(); } catch {} dc = { token: d, stop: !d }; if (d) dcConnect(dc); }
  }
  const state = () => ({ telegram: { on: !!tg.token, ok: !!tg.ok && !tg.error, error: tg.error || '' }, discord: { on: !!dc.token, ok: !!dc.ok && !dc.error, error: dc.error || '', name: dc.name || '', invite: dc.app ? `https://discord.com/oauth2/authorize?client_id=${dc.app}&scope=bot%20applications.commands&permissions=${PERMS}` : '' } });
  /** A message to one linked chat (request approved, ready to watch). */
  async function tell(kind, chatId, text) {
    if (kind === 'telegram' && tg.token) return tgCall(tg.token, 'sendMessage', { chat_id: chatId, text });
    if (kind === 'discord' && dc.token) { const ch = await dcCall(dc.token, 'POST', '/users/@me/channels', { recipient_id: chatId }); return dcCall(dc.token, 'POST', `/channels/${ch.id}/messages`, { content: text.slice(0, 1900) }); }
  }
  async function check(kind, token) {
    if (kind === 'telegram') { const me = await tgCall(token, 'getMe', {}); return '@' + me.username; }
    const me = await dcCall(token, 'GET', '/users/@me'); return me.username;
  }
  // ---------- Discord server: its channels made by the bot, and posts to them ----------
  const need = () => { if (!dc.token) throw new Error('Add the Discord bot first'); return dc.token; };
  const guilds = async () => (await dcCall(need(), 'GET', '/users/@me/guilds')).map(g => ({ id: g.id, name: g.name }));
  const CH = [
    { key: 'welcome', name: 'welcome', topic: 'How this server works: read me first', everyone: true, readOnly: true },
    { key: 'news', name: 'new-on-plex', topic: 'New movies and episodes, as they arrive', readOnly: true },
    { key: 'status', name: 'server-status', topic: 'When the server is down, and when it is back', readOnly: true },
    { key: 'requests', name: 'requests', topic: 'Ask for a movie or show: type /request' },
    { key: 'reports', name: 'report-a-problem', topic: 'Something does not play right? Type /report' }];
  /** Makes (or finds again) the channels, in a "Plex" category; member channels only for the member roles. */
  async function setupServer(gid, have, roleNames, welcome) {
    const t = need(), me = await dcCall(t, 'GET', '/users/@me');
    const [roles, chans] = await Promise.all([dcCall(t, 'GET', `/guilds/${gid}/roles`), dcCall(t, 'GET', `/guilds/${gid}/channels`)]);
    const want = (roleNames || []).map(r => String(r).trim().toLowerCase()).filter(Boolean);
    const member = roles.filter(r => want.includes(String(r.name).toLowerCase()));
    const V = 1024, S = 2048, bot = { id: me.id, type: 1, allow: String(V + S + 16384 + 65536 + 8192), deny: '0' };
    const over = c => [{ id: gid, type: 0, allow: c.everyone ? String(V) : '0', deny: String((c.everyone ? 0 : V) + (c.readOnly ? S : 0)) },
      ...(c.everyone ? [] : member.map(r => ({ id: r.id, type: 0, allow: String(V + (c.readOnly ? 0 : S)), deny: c.readOnly ? String(S) : '0' }))), bot];
    const byId = id => chans.find(c => c.id === id);
    let cat = byId((have || {}).category) || chans.find(c => c.type === 4 && /^plex$/i.test(c.name));
    if (!cat) cat = await dcCall(t, 'POST', `/guilds/${gid}/channels`, { name: 'Plex', type: 4 });
    const out = { category: cat.id }, made = [];
    for (const c of CH) {
      let x = byId((have || {})[c.key]) || chans.find(y => y.type === 0 && y.name === c.name && y.parent_id === cat.id);
      if (x) await dcCall(t, 'PATCH', `/channels/${x.id}`, { topic: c.topic, parent_id: cat.id, permission_overwrites: over(c) });
      else { x = await dcCall(t, 'POST', `/guilds/${gid}/channels`, { name: c.name, type: 0, topic: c.topic, parent_id: cat.id, permission_overwrites: over(c) }); made.push(c.name); }
      out[c.key] = x.id;
    }
    if (welcome) { try { const m = await dcCall(t, 'POST', `/channels/${out.welcome}/messages`, { content: welcome.slice(0, 1990) }); await dcCall(t, 'PUT', `/channels/${out.welcome}/pins/${m.id}`).catch(() => {}); } catch (e) { o.log('Discord welcome: ' + e.message); } }
    return { channels: out, made, roles: member.map(r => r.name), missingRoles: want.filter(w => !member.some(r => r.name.toLowerCase() === w)) };
  }
  /** A post to a channel: text, and optional embeds and one picture (Buffer) shown in the first embed. */
  async function post(channelId, content, embeds, pic, components) {
    const t = need(), body = { content: String(content || '').slice(0, 1900), embeds: (embeds || []).slice(0, 10), ...(components && components.length ? { components } : {}) };
    if (!pic) return dcCall(t, 'POST', `/channels/${channelId}/messages`, body);
    if (body.embeds[0]) body.embeds[0].thumbnail = { url: 'attachment://poster.jpg' };
    const f = new FormData(); f.append('payload_json', JSON.stringify({ ...body, attachments: [{ id: 0, filename: 'poster.jpg' }] })); f.append('files[0]', new Blob([pic], { type: 'image/jpeg' }), 'poster.jpg');
    const r = await fetch(DC() + `/channels/${channelId}/messages`, { method: 'POST', headers: { Authorization: 'Bot ' + t }, body: f, signal: AbortSignal.timeout(30000) });
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.message || 'Discord said no (' + r.status + ')'); return d;
  }
  /** Everyone in the server with the names of their roles (needs Server Members Intent turned on for this bot). */
  async function members(gid) {
    const t = need(), roles = new Map((await dcCall(t, 'GET', `/guilds/${gid}/roles`)).map(r => [r.id, r.name])), out = [];
    let after = '0';
    for (let i = 0; i < 20; i++) {
      let l; try { l = await dcCall(t, 'GET', `/guilds/${gid}/members?limit=1000&after=${after}`); }
      catch (e) { throw new Error(/Missing Access|50001|intent/i.test(e.message) ? 'Discord will not list the members: turn on Server Members Intent for this bot (Developer Portal → your app → Bot)' : e.message); }
      for (const m of l) if (m.user && !m.user.bot) out.push({ id: m.user.id, name: m.nick || m.user.global_name || m.user.username, roles: (m.roles || []).map(r => roles.get(r)).filter(Boolean) });
      if (l.length < 1000) break; after = l[l.length - 1].user.id;
    }
    return { members: out, roles: [...roles.values()].filter(n => n !== '@everyone') };
  }
  /** Makes the roles that are not in the server yet (name, colour); shown apart in the member list. */
  async function makeRoles(gid, list) {
    const t = need(), have = new Set((await dcCall(t, 'GET', `/guilds/${gid}/roles`)).map(r => String(r.name).toLowerCase())), made = [];
    for (const r of list) if (r.name && !have.has(r.name.toLowerCase())) { await dcCall(t, 'POST', `/guilds/${gid}/roles`, { name: r.name, color: r.color || 0, hoist: true, mentionable: false, permissions: '0' }); made.push(r.name); have.add(r.name.toLowerCase()); }
    return made;
  }
  const stop = () => { tg.stop = true; dc.stop = true; try { dc.ws && dc.ws.close(); } catch {} };
  return { sync, state, tell, check, stop, talk, ask, keep, guilds, setupServer, post, members, makeRoles, CHANNELS: CH };
}

module.exports = { create };
