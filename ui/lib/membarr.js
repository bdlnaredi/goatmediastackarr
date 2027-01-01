// Membarr (a Discord bot that invites people with a chosen role to Plex): its config.ini, written by GoatMediaStackarr
// so it starts set up. Only the keys GoatMediaStackarr owns are changed; what Membarr keeps there itself stays.
'use strict';
const SECTION = 'bot_envs';

/** Reads an INI file into { section: { key: value } }, in order. */
function parse(text) {
  const out = {}; let cur = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const l = raw.trim(); if (!l || l.startsWith('#') || l.startsWith(';')) continue;
    const s = /^\[(.+)\]$/.exec(l); if (s) { cur = out[s[1]] = out[s[1]] || {}; continue; }
    const i = l.indexOf('='); if (i < 0 || !cur) continue;
    cur[l.slice(0, i).trim()] = l.slice(i + 1).trim();
  }
  return out;
}
const write = ini => Object.entries(ini).map(([s, kv]) => `[${s}]\n` + Object.entries(kv).map(([k, v]) => `${k} = ${v}`).join('\n')).join('\n\n') + '\n';
// One line each, nothing that would break the file.
const one = v => String(v == null ? '' : v).replace(/[\r\n]/g, ' ').trim();

/** The new config.ini text: Plex's address, key and name, the roles, Plex on. */
function build(oldText, o) {
  const ini = parse(oldText), b = ini[SECTION] = ini[SECTION] || {};
  Object.assign(b, { plex_token: one(o.plexToken), plex_base_url: one(o.plexUrl).replace(/\/+$/, ''), plex_server_name: one(o.plexName), plex_roles: o.roles.map(one).join(','), plex_enabled: 'True' });
  if (o.libs && o.libs.length) b.plex_libs = o.libs.map(one).join(','); else delete b.plex_libs;
  return write(ini);
}
/** What is set up now (no keys). */
function state(text) { const b = parse(text)[SECTION] || {}; return { roles: (b.plex_roles || '').split(',').map(s => s.trim()).filter(Boolean), server: b.plex_server_name || '', libs: b.plex_libs ? b.plex_libs.split(',') : [], plex: /^true$/i.test(b.plex_enabled || '') && !!b.plex_token }; }
/** A Discord bot token: three parts with dots; the first is the bot's id. */
const tokenOk = t => /^[A-Za-z0-9_-]{20,40}\.[A-Za-z0-9_-]{4,10}\.[A-Za-z0-9_-]{20,60}$/.test(String(t || ''));
function botId(t) { try { const id = Buffer.from(String(t).split('.')[0], 'base64').toString(); return /^\d{15,22}$/.test(id) ? id : ''; } catch { return ''; } }
// The link that adds the bot to a server, with what Membarr's guide asks for (Administrator) and its slash commands.
const inviteUrl = id => id ? `https://discord.com/oauth2/authorize?client_id=${id}&scope=bot%20applications.commands&permissions=8` : '';

/** Only the libraries Membarr shares when it invites someone (their names; none = all). */
function setLibs(text, names) { const ini = parse(text), b = ini[SECTION] = ini[SECTION] || {}; if (names && names.length) b.plex_libs = names.map(one).join(','); else delete b.plex_libs; return write(ini); }
module.exports = { parse, build, setLibs, state, tokenOk, botId, inviteUrl };
