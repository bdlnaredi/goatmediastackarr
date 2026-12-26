// Preferred audio language: the original language always; dual or multi audio for the languages added.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup } = require('./helpers');
const fakes = require('../lib/demo');
const LP = require('../lib/langpref');

test('what a title gets, and how a release is judged', () => {
  const p = LP.clean({ extra: ['Hindi', 'Klingon'] });
  assert.deepEqual(p, { on: true, extra: ['Hindi'], wait: false, applied: null });
  assert.equal(LP.want('Hindi', p), 'Hindi', 'a Hindi film: Hindi alone');
  assert.equal(LP.want('English', p), 'English + Hindi (dual audio)');
  assert.equal(LP.want('Korean', LP.clean({ extra: ['Hindi', 'English'] })), 'Korean + Hindi + English (multi audio)');
  assert.equal(LP.want('Korean', LP.clean({})), 'Korean', 'nothing added: the original only');
  const j = (title, langs, orig, q = p) => LP.judge({ title, langs }, q, orig);
  assert.equal(j('Movie.2024.1080p.WEB-DL.Hindi.English.DD5.1', [], 'English').full, true, 'English film with Hindi too');
  assert.deepEqual(j('Movie.2024.1080p.WEB-DL.DD5.1', [], 'English'), { orig: true, dub: false, full: false, missing: ['Hindi'] }, 'no language in the name: the original');
  assert.equal(j('Movie.2024.1080p.Hindi.DD5.1', ['Hindi'], 'Korean').dub, true, 'a Korean film in Hindi only: dubbed');
  assert.equal(j('Movie 2024 1080p Dual Audio Hindi', [], 'Korean').full, true, 'dual audio with Hindi: Korean and Hindi');
  assert.equal(j('Machine.2024.1080p', [], 'Hindi').full, true, '"hin" inside a word is not Hindi; a Hindi film needs nothing more');
  assert.equal(j('Movie.2024.FRENCH.1080p', ['French'], '').dub, false, 'original unknown: never called dubbed');
});

test('Radarr and Sonarr: the original required, dual audio preferred or waited for; search marks each copy', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    const rad = (await a.post('/api/services', { type: 'radarr', name: 'Radarr', url: `${fb}/radarr`, apiKey: 'k' })).data.id;
    await a.post('/api/services', { type: 'sonarr', name: 'Sonarr', url: `${fb}/sonarr`, apiKey: 'k' });
    // Formats left from the older version are replaced.
    fake.state.cfs = { radarr: [{ id: 99, name: 'Audio: Hindi (GoatMediaStackarr)', specifications: [] }], sonarr: [] };
    let r = await a.put('/api/langpref', { extra: ['Hindi'] });
    assert.equal(r.status, 200); assert.ok(r.data.results.every(x => x.ok), JSON.stringify(r.data.results));
    const names = () => fake.state.cfs.radarr.map(f => f.name.replace(' (GoatMediaStackarr)', ''));
    assert.deepEqual(names(), ['Sound: original language', 'Sound: dubbed only', 'Sound: also Hindi']);
    const [orig, dub, hin] = fake.state.cfs.radarr;
    assert.ok(orig.specifications.some(x => x.implementation === 'LanguageSpecification' && x.fields[0].value === -2 && !x.negate), 'Language: Original');
    assert.ok(dub.specifications.every(x => x.negate && x.required), 'dubbed: not the original and no dual/multi name');
    assert.ok(hin.specifications.some(x => x.fields[0].value === 26));
    const qp = fake.state.qp.radarr['2'];
    assert.deepEqual(qp.formatItems.map(x => x.score), [1000, -10000, 100]);
    assert.equal(qp.cutoffFormatScore, 1100); assert.equal(qp.minFormatScore, 0); assert.equal(qp.upgradeAllowed, true);
    assert.deepEqual(qp.language, { id: -1, name: 'Any' });
    assert.equal(fake.state.qp.sonarr['2'].formatItems.length, 3);
    // Waiting for a copy with every language: a "without Hindi" format turns the others away.
    await a.put('/api/langpref', { extra: ['Hindi'], wait: true });
    assert.deepEqual(names(), ['Sound: original language', 'Sound: dubbed only', 'Sound: also Hindi', 'Sound: without Hindi']);
    assert.equal(fake.state.qp.radarr['2'].formatItems.at(-1).score, -10000);
    // Interactive search (an English film, French added): the English+French copy first, the English one "only".
    await a.put('/api/langpref', { extra: ['French'], wait: false });
    r = await a.get(`/api/releases?sid=${rad}&id=1`);
    assert.equal(r.data[0].sound, 'full'); assert.equal(r.data[0].want, 'English + French (dual audio)');
    assert.equal(r.data[1].sound, 'orig'); assert.deepEqual(r.data[1].missing, ['French']);
    // Off: every format of ours is taken away again.
    await a.put('/api/langpref', { on: false });
    assert.deepEqual(names(), []); assert.deepEqual(fake.state.qp.radarr['2'].formatItems, []);
    assert.equal((await a.get('/api/langpref')).data.all.includes('Tamil'), true);
  } finally { await s.stop(); srv.close(); }
});
