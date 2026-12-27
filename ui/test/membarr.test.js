'use strict';
const test = require('node:test'), assert = require('node:assert');
const M = require('../lib/membarr');

test('Membarr config: our keys set, its own kept', () => {
  const old = '[bot_envs]\nowner_id = 123\nchannel_id = 9\nplex_roles = Old\nplex_libs = Movies\n';
  const out = M.build(old, { plexToken: 'tok', plexUrl: 'http://127.0.0.1:32400/', plexName: 'Goat', roles: ['Plex Member', 'VIP\nx'], libs: [] });
  const b = M.parse(out).bot_envs;
  assert.equal(b.owner_id, '123'); assert.equal(b.channel_id, '9');
  assert.equal(b.plex_token, 'tok'); assert.equal(b.plex_base_url, 'http://127.0.0.1:32400');
  assert.equal(b.plex_roles, 'Plex Member,VIP x'); assert.equal(b.plex_enabled, 'True');
  assert.ok(!('plex_libs' in b));
  assert.deepEqual(M.state(out), { roles: ['Plex Member', 'VIP x'], server: 'Goat', libs: [], plex: true });
  assert.deepEqual(M.state(''), { roles: [], server: '', libs: [], plex: false });
});

test('Membarr token: checked, and the add-the-bot link made from it', () => {
  const id = '123456789012345678', t = Buffer.from(id).toString('base64').replace(/=+$/, '') + '.GaBcDe.' + 'x'.repeat(38);
  assert.ok(M.tokenOk(t)); assert.ok(!M.tokenOk('hello')); assert.ok(!M.tokenOk(''));
  assert.equal(M.botId(t), id);
  assert.match(M.inviteUrl(M.botId(t)), /client_id=123456789012345678&scope=bot%20applications\.commands/);
  assert.equal(M.inviteUrl(''), '');
});
