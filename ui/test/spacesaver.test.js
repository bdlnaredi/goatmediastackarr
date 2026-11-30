// Space saver: which files are left alone, the ffmpeg command, and when a new file may take the old one's place.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('../lib/spacesaver');

const probe = (v, extra = {}) => ({ format: { duration: '3600' }, streams: [v, { codec_type: 'audio' }, { codec_type: 'audio' }, ...(extra.more || [])] });

test('files left as they are', () => {
  assert.equal(S.judge(probe({ codec_type: 'video', codec_name: 'hevc' }), 'a.mkv').skip, 'already H.265');
  assert.equal(S.judge(probe({ codec_type: 'video', codec_name: 'av1' }), 'a.mkv').skip, 'already AV1');
  assert.match(S.judge(probe({ codec_type: 'video', codec_name: 'h264', color_transfer: 'smpte2084' }), 'a.mkv').skip, /HDR/);
  assert.match(S.judge(probe({ codec_type: 'video', codec_name: 'h264' }, { more: [{ codec_type: 'subtitle', codec_name: 'subrip' }] }), 'a.mp4').skip, /subtitles/);
  const ok = S.judge(probe({ codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p10le' }), 'a.mkv');
  assert.equal(ok.skip, null); assert.equal(ok.info.audio, 2); assert.equal(ok.info.tenBit, true);
  // A cover picture first does not count as the film.
  const cover = S.judge({ format: { duration: '10' }, streams: [{ codec_type: 'video', codec_name: 'mjpeg', disposition: { attached_pic: 1 } }, { codec_type: 'video', codec_name: 'h264' }] }, 'a.mkv');
  assert.equal(cover.info.codec, 'h264'); assert.equal(cover.info.vi, 1);
});

test('the ffmpeg command: the film re-encoded, the rest copied', () => {
  const cpu = S.args('/m/a.mkv', '/m/a.goat-saver.mkv', { hw: 'cpu', quality: 'balanced' });
  assert.ok(cpu.join(' ').includes('-map 0 -map_metadata 0 -map_chapters 0 -c copy'));
  assert.ok(cpu.join(' ').includes('-c:v:0 libx265 -preset medium -crf 23'));
  const va = S.args('/m/a.mkv', '/m/o.mkv', { hw: 'vaapi', quality: 'smaller', tenBit: true, vi: 1 }).join(' ');
  assert.ok(va.includes('-vaapi_device /dev/dri/renderD128') && va.includes('-filter:v:1 format=p010,hwupload') && va.includes('-c:v:1 hevc_vaapi') && va.includes('-qp 28'));
  const nv = S.args('/m/a.mp4', '/m/o.mp4', { hw: 'nvenc', quality: 'best' }).join(' ');
  assert.ok(nv.includes('hevc_nvenc') && nv.includes('-cq 24') && nv.includes('-tag:v:0 hvc1') && nv.includes('-map -0:d'));
  assert.equal(S.detectHw('auto', p => p === '/dev/dri/renderD128'), 'vaapi');
  assert.equal(S.detectHw('auto', p => p === '/dev/nvidia0'), 'nvenc');
  assert.equal(S.detectHw('auto', () => false), 'cpu');
});

test('the new file must be as long, keep the audio and be smaller', () => {
  const b = { info: { codec: 'h264', dur: 3600, audio: 2 } };
  assert.equal(S.check(b, { info: { codec: 'hevc', dur: 3600.5, audio: 2 } }, 10e9, 5e9), null);
  assert.match(S.check(b, { info: { codec: 'hevc', dur: 3000, audio: 2 } }, 10e9, 5e9), /long/);
  assert.match(S.check(b, { info: { codec: 'hevc', dur: 3600, audio: 1 } }, 10e9, 5e9), /audio/);
  assert.match(S.check(b, { info: { codec: 'hevc', dur: 3600, audio: 2 } }, 10e9, 9e9), /10% smaller/);
  assert.match(S.check(b, { info: { codec: 'h264', dur: 3600, audio: 2 } }, 10e9, 5e9), /not H.265/);
});

test('the night window, also past midnight', () => {
  const at = h => new Date(2026, 0, 1, h, 30);
  assert.equal(S.inWindow(1, 7, at(3)), true); assert.equal(S.inWindow(1, 7, at(8)), false);
  assert.equal(S.inWindow(23, 6, at(0)), true); assert.equal(S.inWindow(23, 6, at(12)), false); assert.equal(S.inWindow(23, 6, at(23)), true);
});
