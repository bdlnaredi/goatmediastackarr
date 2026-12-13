'use strict';
// Wake and sleep the server. GoatMediaStackarr runs in a container, so it puts the computer it runs on to sleep
// through SSH with a key it makes itself (the admin adds that key to the computer once: on Unraid, Users → root →
// SSH authorized keys). Sleeping is only when nothing is going on: nobody watching, nothing downloading, no file
// being made smaller, inside the hours chosen. It can set the computer's clock to wake it in the morning, and the
// Android app wakes it with Wake-on-LAN (a "magic packet" to its network card).
const crypto = require('crypto');

/** A new SSH key: { priv (OpenSSH PEM, PKCS8), pub ('ssh-ed25519 AAAA… goatmediastackarr') }. */
function makeKey() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const str = b => { const l = Buffer.alloc(4); l.writeUInt32BE(b.length); return Buffer.concat([l, b]); };
  const blob = Buffer.concat([str(Buffer.from('ssh-ed25519')), str(raw)]);
  return { priv: privateKey.export({ format: 'pem', type: 'pkcs8' }), pub: 'ssh-ed25519 ' + blob.toString('base64') + ' goatmediastackarr' };
}

/** "aa:bb:cc:dd:ee:ff" (any separators) → normalized, or '' when it is not a MAC address. */
function mac(s) {
  const h = String(s || '').toLowerCase().replace(/[^0-9a-f]/g, '');
  return h.length === 12 ? h.match(/../g).join(':') : '';
}

/** The Wake-on-LAN packet for a MAC address: 6 × 0xff, then the address 16 times. */
function magic(m) {
  const b = Buffer.from(mac(m).replace(/:/g, ''), 'hex'); if (b.length !== 6) throw new Error('Not a MAC address');
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(b)]);
}

/** Whether [d] is inside the sleep hours ("00:30" to "06:30", over midnight too). */
function inHours(from, to, d = new Date()) {
  const p = s => { const m = /^(\d\d):(\d\d)$/.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : null; };
  const f = p(from), t = p(to), n = d.getHours() * 60 + d.getMinutes(); if (f == null || t == null || f === t) return false;
  return f < t ? n >= f && n < t : n >= f || n < t;
}

/** The next time the clock reads "HH:MM" after [d], as seconds since 1970 (for rtcwake). */
function nextAt(hm, d = new Date()) {
  const m = /^(\d\d):(\d\d)$/.exec(String(hm || '')); if (!m) return 0;
  const t = new Date(d); t.setHours(+m[1], +m[2], 0, 0); if (t <= d) t.setDate(t.getDate() + 1);
  return Math.floor(t / 1000);
}

/** The command run on the computer: sleep now, or sleep and wake at [wakeAt] (rtcwake), with "mem" (suspend to RAM). */
const command = (wakeAt) => wakeAt > 0
  ? `command -v rtcwake >/dev/null && rtcwake -m mem -t ${Math.floor(wakeAt)} || (echo -n mem > /sys/power/state)`
  : 'sync; echo -n mem > /sys/power/state';

module.exports = { makeKey, mac, magic, inHours, nextAt, command };
