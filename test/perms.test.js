// Fixing file permissions: only inside the media and downloads folders, never through links, and every file and folder
// given read and write rights for the owner and group.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const P = require('../goat/perms');

test('only folders inside the allowed ones, links followed to where they really are', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'perm-'))), media = path.join(root, 'media'), other = path.join(root, 'etc');
  fs.mkdirSync(path.join(media, 'Films'), { recursive: true }); fs.mkdirSync(other);
  fs.symlinkSync(other, path.join(media, 'sneaky'));
  assert.equal(P.allowed(path.join(media, 'Films'), [media]), path.join(media, 'Films'));
  assert.equal(P.allowed(media, [media]), media);
  assert.equal(P.allowed(path.join(media, 'sneaky'), [media]), null, 'a link out of the media folder');
  assert.equal(P.allowed(other, [media]), null);
  assert.equal(P.allowed(path.join(media, '..', 'etc'), [media]), null);
  assert.equal(P.allowed('relative/path', [media]), null);
  assert.equal(P.allowed(path.join(media, 'missing'), [media]), null);
});

test('files and folders get read and write rights for owner and group', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'perm-')), d = path.join(root, 'Movie (2026)'), f = path.join(d, 'movie.mkv');
  fs.mkdirSync(d); fs.writeFileSync(f, 'x'); fs.chmodSync(f, 0o604); fs.chmodSync(d, 0o705);
  const r = await P.fix(root, { uid: process.getuid(), gid: process.getgid() });
  assert.equal(fs.statSync(f).mode & 0o777, 0o664); assert.equal(fs.statSync(d).mode & 0o777, 0o775);
  assert.ok(r.checked >= 3); assert.ok(r.fixed >= 2); assert.equal(r.failed, 0);
  const again = await P.fix(root, { uid: process.getuid(), gid: process.getgid() });
  assert.equal(again.fixed, 0, 'nothing left to fix');
});
