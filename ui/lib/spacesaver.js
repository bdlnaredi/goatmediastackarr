'use strict';
// Space saver: big video files in the library re-encoded to H.265 (HEVC), which takes about half the space for the
// same picture. Only what this file works out lives here (which files, the ffmpeg command, checking the result), so
// it can be tested; the server runs it at night, one file at a time.
const fs = require('fs'), path = require('path'), { execFile } = require('child_process');

const EXTS = new Set(['.mkv', '.mp4', '.m4v']);
// Quality: the encoder's constant-quality number for each choice (lower = better picture, bigger file).
const Q = {
  cpu: { smaller: 26, balanced: 23, best: 20 },
  vaapi: { smaller: 28, balanced: 25, best: 22 },
  nvenc: { smaller: 30, balanced: 27, best: 24 },
};

/** The graphics hardware this container can use for encoding: 'vaapi' (Intel/AMD, /dev/dri), 'nvenc' (NVIDIA) or 'cpu'. */
function detectHw(want = 'auto', exists = fs.existsSync) {
  if (want === 'cpu' || want === 'vaapi' || want === 'nvenc') return want;
  if (exists('/dev/nvidia0') || exists('/dev/nvidiactl')) return 'nvenc';
  if (exists('/dev/dri/renderD128')) return 'vaapi';
  return 'cpu';
}

/** Video files under [dir] of at least [minBytes], biggest first; hidden folders and the recycle bin are skipped. */
function scan(dir, minBytes, limit = 20000, onLeftover = null) {
  const out = [], stack = [dir];
  while (stack.length && out.length < limit) {
    const d = stack.pop();
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { stack.push(p); continue; }
      if (e.isFile() && /\.goat-saver\./.test(e.name)) { if (onLeftover) onLeftover(p); continue; }
      if (!e.isFile() || !EXTS.has(path.extname(e.name).toLowerCase())) continue;
      let st; try { st = fs.statSync(p); } catch { continue; }
      if (st.size >= minBytes) out.push({ path: p, size: st.size, links: st.nlink, mtime: st.mtimeMs });
    }
  }
  return out.sort((a, b) => b.size - a.size);
}

function ffprobe(file, bin = 'ffprobe') {
  return new Promise((ok, bad) => execFile(bin, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { maxBuffer: 16 * 1024 * 1024, timeout: 120000 }, (e, so) => {
    if (e) return bad(new Error('could not read the file (' + String(e.message).split('\n')[0].slice(0, 160) + ')'));
    try { ok(JSON.parse(so)); } catch { bad(new Error('could not read the file')); }
  }));
}

/** What the file is: its main video stream, how many audio tracks, length; and why it should be left alone (or null). */
function judge(probe, file) {
  const st = probe.streams || [], v = st.find(s => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
  const audio = st.filter(s => s.codec_type === 'audio').length, dur = +((probe.format || {}).duration) || +(v && v.duration) || 0;
  const info = { vi: v ? st.filter(s => s.codec_type === 'video').indexOf(v) : 0, codec: v ? v.codec_name : '', width: v ? +v.width : 0, height: v ? +v.height : 0, audio, dur, tenBit: !!(v && /10|12/.test(String(v.pix_fmt || ''))) };
  let skip = null;
  if (!v) skip = 'no video in it';
  else if (/^(hevc|h265|av1|vvc)$/i.test(v.codec_name)) skip = 'already ' + (v.codec_name === 'av1' ? 'AV1' : 'H.265');
  else if (/smpte2084|arib-std-b67/.test(String(v.color_transfer || '')) || (v.side_data_list || []).some(x => /dovi|dolby/i.test(JSON.stringify(x)))) skip = 'HDR or Dolby Vision (kept as it is)';
  else if (!dur) skip = 'its length could not be read';
  else if (path.extname(file).toLowerCase() !== '.mkv' && st.some(s => s.codec_type === 'subtitle' && !/mov_text/.test(s.codec_name))) skip = 'subtitles this file type cannot keep';
  return { info, skip };
}

/** The ffmpeg command: the first video re-encoded, every other track (audio, subtitles, fonts, chapters) copied as it is. */
function args(input, output, { hw = 'cpu', quality = 'balanced', tenBit = false, vi = 0 } = {}) {
  const q = (Q[hw] || Q.cpu)[quality] || Q.cpu.balanced, mp4 = path.extname(output).toLowerCase() !== '.mkv';
  const a = ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats'];
  if (hw === 'vaapi') a.push('-vaapi_device', '/dev/dri/renderD128');
  a.push('-i', input, '-map', '0', '-map_metadata', '0', '-map_chapters', '0', '-c', 'copy');
  if (mp4) a.push('-map', '-0:d');
  const V = ':v:' + vi;
  if (hw === 'vaapi') a.push('-filter' + V, `format=${tenBit ? 'p010' : 'nv12'},hwupload`, '-c' + V, 'hevc_vaapi', '-rc_mode', 'CQP', '-qp', String(q));
  else if (hw === 'nvenc') a.push('-c' + V, 'hevc_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', String(q), '-b' + V, '0');
  else a.push('-c' + V, 'libx265', '-preset', 'medium', '-crf', String(q), '-x265-params', 'log-level=error');
  if (mp4) a.push('-tag' + V, 'hvc1', '-movflags', '+faststart');
  a.push('-max_muxing_queue_size', '4096', output);
  return a;
}

/** Whether the new file can take the old one's place: as long, H.265, the same audio tracks, and smaller enough. */
function check(before, after, sizeBefore, sizeAfter, minSave = 15) {
  if (!after.info || after.info.codec !== 'hevc') return 'the new file is not H.265';
  if (Math.abs(after.info.dur - before.info.dur) > Math.max(2, before.info.dur * 0.002)) return `the new file is ${Math.round(after.info.dur)} s long instead of ${Math.round(before.info.dur)} s`;
  if (after.info.audio !== before.info.audio) return `the new file has ${after.info.audio} audio tracks instead of ${before.info.audio}`;
  if (sizeAfter > sizeBefore * (1 - minSave / 100)) return `it would only be ${Math.max(0, Math.round((1 - sizeAfter / sizeBefore) * 100))}% smaller`;
  return null;
}

/** Whether [now] is inside the night window [start, end) in hours (it may run past midnight, e.g. 23 to 6). */
function inWindow(start, end, now = new Date()) {
  const h = now.getHours() + now.getMinutes() / 60;
  if (start === end) return true;
  return start < end ? h >= start && h < end : h >= start || h < end;
}

module.exports = { EXTS, Q, detectHw, scan, ffprobe, judge, args, check, inWindow };
