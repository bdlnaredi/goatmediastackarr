#!/usr/bin/env node
// What an app pack is made from, as one short hash: the Dockerfile stages that build it (the pack's own stage and,
// one after another, every stage it copies from or starts from) and the files of this repository those stages copy
// in. With the app's version, it names the pack (scripts/packs.sh): a release whose pack for an app would be made the
// same way, from the same version, reuses the pack already published, so containers download nothing again.
//
//   node scripts/pack-recipe.js <stage, e.g. pack-seerr>
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');

function stages(text) {
  const out = {}; let cur = null;
  for (const line of text.split('\n')) {
    const m = /^FROM\s+(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
    if (m) { cur = { name: (m[2] || '').toLowerCase(), from: m[1].toLowerCase(), lines: [line] }; if (cur.name) out[cur.name] = cur; continue; }
    if (cur) cur.lines.push(line);
  }
  return out;
}

function recipe(name, dockerfile = path.join(__dirname, '..', 'Dockerfile'), root = path.join(__dirname, '..')) {
  const text = fs.readFileSync(dockerfile, 'utf8'), all = stages(text);
  // Global ARGs (before the first FROM) can be used in any stage.
  const head = text.split(/^FROM\s/m)[0];
  const h = crypto.createHash('sha256'); h.update(head);
  const seen = new Set(), todo = [name.toLowerCase()];
  while (todo.length) {
    const n = todo.shift(); if (seen.has(n) || !all[n]) continue; seen.add(n);
    const st = all[n]; h.update('\n#stage ' + n + '\n' + st.lines.join('\n'));
    if (all[st.from]) todo.push(st.from);
    for (const l of st.lines) {
      for (const f of l.matchAll(/--from=([\w.-]+)/g)) if (all[f[1].toLowerCase()]) todo.push(f[1].toLowerCase());
      // Files of this repository copied in (COPY without --from): their content counts too.
      const c = /^\s*(?:COPY|ADD)\s+(?!.*--from=)(.*)$/i.exec(l);
      if (c) for (const src of c[1].replace(/--\S+/g, '').trim().split(/\s+/).slice(0, -1)) {
        const p = path.join(root, src);
        if (fs.existsSync(p) && fs.statSync(p).isFile()) h.update('\n#file ' + src + '\n' + fs.readFileSync(p));
      }
    }
  }
  if (!seen.size) throw new Error('No stage named ' + name);
  return h.digest('hex').slice(0, 12);
}

module.exports = { recipe, stages };
if (require.main === module) {
  try { console.log(recipe(process.argv[2] || '')); } catch (e) { console.error(e.message); process.exit(1); }
}
