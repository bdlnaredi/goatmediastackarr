const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../lib/plexaccess');

test('age ratings: every kind Plex keeps, with or without a country in front; unknown ones count as adult', () => {
  assert.equal(A.ageOf('G'), 0); assert.equal(A.ageOf('in/U'), 0); assert.equal(A.ageOf('TV-Y7'), 7); assert.equal(A.ageOf('PG'), 7);
  assert.equal(A.ageOf('in/UA'), 13); assert.equal(A.ageOf('PG-13'), 13); assert.equal(A.ageOf('gb/12A'), 13); assert.equal(A.ageOf('TV-14'), 13);
  assert.equal(A.ageOf('gb/15'), 15); assert.equal(A.ageOf('de/16'), 16); assert.equal(A.ageOf('R'), 17); assert.equal(A.ageOf('TV-MA'), 17);
  assert.equal(A.ageOf('in/A'), 18); assert.equal(A.ageOf('NC-17'), 18); assert.equal(A.ageOf('NR'), 18); assert.equal(A.ageOf(''), 18);
});

test('a profile becomes plex.tv filter text from the ratings the libraries really have', () => {
  const have = ['G', 'PG', 'PG-13', 'R', 'in/U', 'in/UA', 'in/A', 'TV-Y', 'TV-14', 'TV-MA', 'gb/15', 'NR'];
  const p = a => A.clean({ id: 'x', maxAge: a, libs: [], blockLabels: [], onlyLabels: [] });
  assert.equal(A.filterOf(p(7), have), 'contentRating=G%2CPG%2CTV-Y%2Cin/U');
  assert.equal(A.filterOf(p(12), have), 'contentRating=G%2CPG%2CTV-Y%2Cin/U');
  assert.equal(A.filterOf(p(15), have), 'contentRating=G%2CPG%2CPG-13%2CTV-14%2CTV-Y%2Cgb/15%2Cin/U%2Cin/UA');
  assert.equal(A.filterOf(p(18), have), '', 'adults: nothing hidden');
  assert.equal(A.filterOf(A.clean({ id: 'y', maxAge: 18, blockLabels: 'adult, gore', onlyLabels: '' }), have), 'label!=adult%2Cgore');
  assert.match(A.filterOf(p(7), []), /__none__/, 'no ratings known: a kids profile sees nothing rather than everything');
  assert.ok(A.sameFilter('contentRating=G%2CPG', 'contentRating=PG,G')); assert.ok(A.sameFilter('contentRating%3DG%252CPG', 'contentRating=G%2CPG'));
});

test('who gets which profile: by hand, then the first profile whose Discord role they have, then Default', () => {
  const c = A.cfgOf({ profiles: A.STARTER, manual: { 9: 'mature' } });
  assert.equal(A.pick(c, { id: '1', roles: ['Friends', 'kids'] }).p.id, 'kids', 'Kids is above Friends in the list');
  assert.equal(A.pick(c, { id: '2', roles: ['Friends'] }).p.id, 'friends');
  assert.equal(A.pick(c, { id: '3', roles: ['Gamers'] }).p.id, 'default');
  assert.equal(A.pick(c, { id: '9', roles: ['Kids'] }).p.id, 'mature', 'set by hand wins');
});

test('what must change for one person', () => {
  const map = { 1: 9001, 2: 9002, 3: 9003 }, kids = A.clean({ id: 'k', maxAge: 7, libs: ['1', '2'], sync: false }, 0), r = ['G', 'R'];
  const f = { id: '5', sync: false, filterMovies: '', filterTelevision: '', share: { id: '77', libs: 3, all: true } };
  assert.deepEqual(A.plan(kids, f, r, map), { filters: true, libs: true, filter: 'contentRating=G', ids: [9001, 9002], sync: false });
  assert.equal(A.plan(kids, { ...f, filterMovies: 'contentRating=G', filterTelevision: 'contentRating=G', share: { id: '77', libs: 2, all: false } }, r, map, '9001,9002'), null, 'already right');
  assert.ok(A.plan(kids, { ...f, filterMovies: 'contentRating=G', filterTelevision: 'contentRating=G', share: { id: '77', libs: 2, all: false } }, r, map, '9001,9003').libs, 'two libraries, but not the same two');
  const x = A.friends('<MediaContainer><User id="5" title="Ravi" email="R@x.com" allowSync="1" filterMovies="contentRating=G%2CPG" filterTelevision=""><Server id="77" machineIdentifier="m1" numLibraries="2" allLibraries="0"/></User><User id="6" home="1" title="kid"/><User id="7" title="Pending"/></MediaContainer>', 'm1');
  assert.deepEqual(x.map(y => [y.id, y.email, y.sync, y.share ? y.share.id : undefined]), [['5', 'r@x.com', true, '77'], ['7', '', false, undefined]], 'Plex Home users are left to Plex');
});

test('stream rules: bedtime, screens at once, highest quality', () => {
  const kids = A.clean({ id: 'k', maxStreams: 1, maxRes: 720, bedtime: { from: '21:00', to: '07:00', school: false } }, 0);
  const day = new Date(2027, 0, 6, 15, 0), night = new Date(2027, 0, 6, 22, 30);
  assert.equal(A.streamRule(kids, { outH: 720 }, 1, day), null);
  assert.equal(A.streamRule(kids, { outH: 720 }, 1, night).kind, 'bedtime');
  assert.equal(A.streamRule(kids, { outH: 720 }, 2, day).kind, 'streams', 'a second screen');
  assert.equal(A.streamRule(kids, { outH: 1080 }, 1, day).kind, 'quality');
  assert.match(A.streamRule(kids, { outH: 1080 }, 1, day).why, /720p or lower/);
  assert.equal(A.streamRule(A.clean({ id: 'a' }, 0), { outH: 2160 }, 5, night), null, 'no rules: anything goes');
});
