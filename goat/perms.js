'use strict';
// Fixes file permissions in the media and download folders: everything handed to the PUID user and group, folders
// readable, writable and enterable by them, files readable and writable by them. For files another program (or Unraid's
// root user) made, which Sonarr, Radarr and the others cannot rename, move or delete ("Access to the path … is denied").
// Runs in the control service (as root). Only folders under the media, downloads or /data folders are accepted.
const fs = require('fs'), path = require('path');

const ROOTS = () => [...new Set([process.env.MEDIA_DIR || '/media', process.env.DOWNLOADS_DIR || '/downloads', '/media', '/downloads', '/data'].map(p => path.resolve(p)))];

/** The folder to fix, checked: real (no links leading out), existing, and under one of the allowed folders. */
function allowed(p, roots = ROOTS()) {
  if (typeof p !== 'string' || !p.startsWith('/') || p.length > 4096 || p.includes('\0')) return null;
  let real; try { real = fs.realpathSync(p); } catch { return null; }
  return roots.some(r => real === r || real.startsWith(r + path.sep)) ? real : null;
}

/** Walks [dir] and fixes what needs it. Returns { checked, fixed, failed }. Never follows links. Yields now and then. */
async function fix(dir, { uid, gid, onProgress = () => {}, limit = 5e6 } = {}) {
  const st = { checked: 0, fixed: 0, failed: 0, lastError: '' };
  const one = (p, s) => {
    st.checked++;
    const want = s.isDirectory() ? (s.mode | 0o770) & 0o7777 : (s.mode | 0o660) & 0o7777;
    let changed = false;
    try {
      if (s.uid !== uid || s.gid !== gid) { fs.lchownSync(p, uid, gid); changed = true; }
      if (!s.isSymbolicLink() && (s.mode & 0o7777) !== want) { fs.chmodSync(p, want); changed = true; }
    } catch (e) { st.failed++; st.lastError = `${p}: ${e.code || e.message}`; }
    if (changed) st.fixed++;
  };
  const stack = [dir];
  try { one(dir, fs.lstatSync(dir)); } catch (e) { st.failed++; st.lastError = e.message; return st; }
  while (stack.length && st.checked < limit) {
    const d = stack.pop();
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { st.failed++; st.lastError = `${d}: ${e.code || e.message}`; continue; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      let s; try { s = fs.lstatSync(p); } catch { continue; }
      one(p, s);
      if (s.isDirectory()) stack.push(p);
    }
    if (st.checked % 2000 < ents.length + 1) { onProgress({ ...st }); await new Promise(r => setImmediate(r)); }
  }
  return st;
}

module.exports = { allowed, fix, ROOTS };
