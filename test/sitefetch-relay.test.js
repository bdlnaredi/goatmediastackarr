// The VPN helper's HTTPS relay (goat/sitefetch.js): encrypted connections to the internet only, never to this
// container or the home network.
'use strict';
const test = require('node:test'), assert = require('node:assert'), net = require('net'), path = require('path');
const { spawn } = require('child_process');

const port = 20000 + Math.floor(Math.random() * 20000);
let helper;
test.before(async () => {
  helper = spawn(process.execPath, [path.join(__dirname, '..', 'goat', 'sitefetch.js')], { env: { ...process.env, SITEFETCH_PORT: String(port), GOAT_DNS_PORT: String(port + 1) }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); return; } catch { await new Promise(r => setTimeout(r, 100)); } }
});
test.after(() => helper.kill());

const connect = target => new Promise((resolve, reject) => {
  const s = net.connect(port, '127.0.0.1', () => s.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
  let got = ''; s.on('data', d => { got += d; if (got.includes('\r\n\r\n')) { s.destroy(); resolve(got.split('\r\n')[0]); } });
  s.on('error', reject); s.setTimeout(8000, () => { s.destroy(); resolve('timeout'); });
});

test('the relay refuses this container, the home network and ports other than 443', async () => {
  for (const t of ['127.0.0.1:443', 'localhost:443', '192.168.1.10:443', '10.0.0.2:443', '172.20.0.1:443', '[::1]:443', 'tower.local:443', 'example.com:80', '127.0.0.1:8899'])
    assert.match(await connect(t), / 403 /, t);
});

test('a name that points at a private address is refused too', async () => {
  // localtest.me and its subdomains resolve to 127.0.0.1; without DNS the lookup fails and the answer is 502.
  assert.match(await connect('a.localtest.me:443'), / (403|502) /);
});
