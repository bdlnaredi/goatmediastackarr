// Takes the README screenshots: starts the interface in demo mode (pretend apps, nothing real is touched)
// and photographs the main pages with a headless Chromium.
//   npm install --no-save playwright && npx playwright install chromium && node scripts/screenshots.js
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');

const PORT = 2806, BASE = `http://127.0.0.1:${PORT}`;
const OUT = path.join(__dirname, '..', 'docs', 'screenshots');
const sleep = ms => new Promise(r => setTimeout(r, ms));


// Pretend container status for the Stack page: VPN connected, everything wired, logins made.
function goatDemo() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'goat-shots-c-')), cfg = path.join(d, 'config'), run = path.join(d, 'run');
  fs.mkdirSync(path.join(cfg, 'goat'), { recursive: true }); fs.mkdirSync(path.join(cfg, 'vpn'), { recursive: true }); fs.mkdirSync(run);
  fs.writeFileSync(path.join(cfg, 'goat', 'secrets.json'), JSON.stringify({ jellyfinUser: 'goat-admin', jellyfinPass: 'demo-password', qbitUser: 'goat', qbitPass: 'demo-password' }));
  fs.writeFileSync(path.join(cfg, 'vpn', 'proton-NL-42.conf'), '[Interface]\n');
  fs.writeFileSync(path.join(run, 'vpn.json'), JSON.stringify({ enabled: true, state: 'up', ip: '185.107.56.12', country: 'NL', port: '51234', type: 'wireguard', apps: ['qbittorrent', 'sabnzbd', 'prowlarr'], message: 'Connected' }));
  const ok = r => ({ ok: true, result: r });
  fs.writeFileSync(path.join(cfg, 'goat', 'wired.json'), JSON.stringify({ at: Date.now(), steps: { sonarr: ok({}), radarr: ok({}), lidarr: ok({}), prowlarr: ok({}), jellyfin: ok({}), seerr: ok({}) } }));
  const mf = path.join(cfg, 'goat', 'managed.json'); fs.writeFileSync(mf, JSON.stringify({ services: [] }));
  // A little of what the apps of the stack write, for the Logs page (it reads /config/logs/<app>/current).
  const logs = path.join(d, 'logs'), t = m => new Date(Date.now() - m * 60000).toISOString();
  const lines = { vpn: [[52, '[goat-vpn] Connecting to PIA (netherlands)'], [52, '[goat-vpn] PIA region: Netherlands'], [51, '[goat-vpn] Forwarded port 51234 set in qBittorrent.'], [6, '[goat-vpn] Port forwarding: 51234 renewed']],
    sonarr: [[48, '[Info] RssSyncService: RSS Sync Completed. Reports found: 100, Reports grabbed: 2'], [31, '[Info] DownloadDecisionMaker: Processing 100 releases'],
      [17, '[Warn] IndexerSearch: Indexer Broken Tracker is unavailable due to failures'], [9, '[Error] DownloadedEpisodesImportService: Import failed, path does not exist or is not accessible by Sonarr: /downloads/torrents/Glass.City.S02E06'], [2, '[Info] EpisodeImport: Imported Glass City S02E07 (1080p WEB-DL)']],
    qbittorrent: [[40, '(N) qBittorrent v5.0.2 started'], [25, '(N) Added new torrent. Torrent: "Glass.City.S02E07.1080p.WEB-DL"'], [12, '(W) Tracker is not working: tracker.example.org']],
    ui: [[55, 'GoatMediaStackarr listening on 2806'], [20, '[wire] Sonarr, Radarr and Lidarr connected to qBittorrent and Prowlarr']] };
  for (const [k, l] of Object.entries(lines)) { fs.mkdirSync(path.join(logs, k), { recursive: true }); fs.writeFileSync(path.join(logs, k, 'current'), l.map(([m, x]) => t(m) + ' ' + x).join('\n') + '\n'); }
  return { GOAT_LOGS: logs, GOAT_MANAGED: mf, GOAT_RUN: run, GOAT_CONFIG_DIR: cfg, GOAT_WIRED: path.join(cfg, 'goat', 'wired.json'), GOAT_BIN: path.join(__dirname, '..', 'goat') };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const ui = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..', 'ui'),
    env: { ...process.env, ...goatDemo(), DEMO: '1', FEST_DATE: process.env.FEST_DATE || '2027-10-26', PORT: String(PORT), DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'goat-shots-')) },
    stdio: 'inherit',
  });
  try {
    for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await sleep(200); }
    const browser = await chromium.launch();
    const shot = async (page, name, fullPage = false) => { await sleep(2200); await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage }); console.log('saved', name); };
    const signIn = async ctx => {
      const r = await ctx.request.post(BASE + '/api/login', { data: { name: 'demo', password: 'demo-mediahub' } });
      if (!r.ok()) throw new Error('demo sign-in failed: ' + r.status());
    };
    // A browser with a chosen style (Appearance → Style) and theme.
    const open = async (style, o = {}) => {
      const ctx = await browser.newContext({ viewport: o.phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: o.phone ? 2 : 1,
        isMobile: !!o.phone, hasTouch: !!o.phone, colorScheme: o.light ? 'light' : 'dark' });
      await ctx.addInitScript(([st, th]) => { try { localStorage.setItem('mh-ui', JSON.stringify({ style: st, theme: th, seenVer: 'demo', motion: 'off' })); } catch {} }, [style, o.light ? 'light' : 'dark']);
      await signIn(ctx);
      const page = await ctx.newPage(); page.on('pageerror', e => { throw e; });
      return { ctx, page };
    };
    const go = async (page, url) => { await page.goto(BASE + url); await sleep(1800); };

    // Sign-in page, before signing in.
    const anon = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'dark' });
    const lp = await anon.newPage(); await lp.goto(BASE); await shot(lp, 'login'); await anon.close();

    // A new install opens on the Stack page with its setup checklist. After "I'm done" it opens on the dashboard.
    { const { ctx, page } = await open('aurora'); await go(page, '/'); await shot(page, 'stack-setup'); await ctx.close(); }

    // The dashboard in every style on a computer, and the most-used ones on a phone.
    for (const st of ['aurora', 'cinema', 'dash', 'glass', 'compact', 'neon', 'paper', 'arr', 'clay', 'rangoli', 'retro', 'pop']) {
      let { ctx, page } = await open(st); await go(page, '/dashboard'); await shot(page, 'style-' + st); await ctx.close();
      if (['aurora', 'cinema', 'rangoli', 'pop'].includes(st)) { ({ ctx, page } = await open(st, { phone: true })); await go(page, '/dashboard'); await shot(page, 'phone-' + st); await ctx.close(); }
    }
    const light = await open('dash', { light: true }); await go(light.page, '/downloads'); await shot(light.page, 'style-dash-light'); await light.ctx.close();

    // Every main page, in the Aurora style. Every page has its own address.
    const { ctx, page } = await open('aurora');
    const PAGES = [['/discover', 'discover'], ['/library', 'library'], ['/downloads', 'downloads'], ['/requests', 'requests'], ['/upcoming', 'upcoming'],
      ['/indexers', 'indexers'], ['/health', 'health'], ['/stats', 'stats'], ['/usenet', 'usenet'], ['/stack', 'stack'], ['/settings/apps', 'settings-apps']];
    for (const [url, name] of PAGES) {
      await go(page, url);
      if (new URL(page.url()).pathname !== url) throw new Error(`${url} moved to ${new URL(page.url()).pathname}`);
      await shot(page, name, name === 'stack');
    }
    // The menu as a bar across the top (Cinema), with a group open.
    { const c = await open('cinema'); await go(c.page, '/dashboard'); await c.page.hover('.ng:nth-child(3) .ngh'); await sleep(400); await c.page.screenshot({ path: path.join(OUT, 'menu-cinema.png') }); console.log('saved menu-cinema'); await c.ctx.close(); }
    // A movie opened from the library: its own address, cast and More like this; Back closes it.
    await go(page, '/library'); await page.locator('#g [data-v]').first().click(); await sleep(1500);
    const item = new URL(page.url()).pathname;
    if (!/^\/library\/(tv|movies)\/[^/]+\/[^/]+$/.test(item)) throw new Error(`opening a library item gave the address ${item}`);
    await shot(page, 'library-item');
    await page.goBack(); await sleep(800);
    if (await page.locator('.ov').count()) throw new Error('Back did not close the library item');
    // A title page and an actor's filmography.
    await page.evaluate(() => titlePage('movie', 5001, {})); await shot(page, 'title');
    await page.locator('.ov .cst').first().click(); await shot(page, 'person');
    await page.evaluate(() => document.querySelectorAll('.ov').forEach(o => o.close && o.close()));
    // What's new and the style picker.
    await page.evaluate(() => whatsNew()); await shot(page, 'whats-new');
    await page.evaluate(() => document.querySelectorAll('.ov').forEach(o => o.close && o.close()));
    await page.evaluate(() => appearance()); await shot(page, 'appearance');
    await ctx.close();

    // Pages added later: Logs, Suggestions, a request's conversation, Year in review, Replace cam copies, the status page.
    {
      const { ctx, page } = await open('aurora'), api = (m, u, data) => ctx.request.fetch(BASE + u, { method: m, data });
      await go(page, '/logs'); await page.waitForSelector('.lgl'); await shot(page, 'logs');
      for (const [title, body, kind] of [['Dark mode for the home-screen widget', 'It is very bright at night.', 'feature'], ['Search crashes when I type an emoji', '', 'bug'], ['Show who requested a title on its page', 'So I know who to ask about it.', 'feature']])
        await api('POST', '/api/suggestions', { title, body, kind });
      await go(page, '/suggestions'); await shot(page, 'suggestions');
      const rq = await (await api('GET', '/api/requests')).json(), r1 = Array.isArray(rq) && rq[0];
      if (r1) {
        await api('POST', `/api/requests/${r1.id}/messages`, { text: 'On its way! The 4K copy comes out next month, so I will swap it in then.' });
        await go(page, '/requests'); await page.locator('#q [data-tk]').first().click(); await shot(page, 'request-talk');
        await page.evaluate(() => document.querySelectorAll('.ov').forEach(o => o.close && o.close()));
      }
      if (await page.evaluate(() => typeof wrappedOpen === 'function')) { await page.evaluate(() => wrappedOpen(wrapYear(), 'all')); await shot(page, 'year-in-review'); await page.evaluate(() => document.querySelectorAll('.ov').forEach(o => o.close && o.close())); }
      await go(page, '/settings/rules'); const cp = page.locator('#camp'); if (await cp.count()) { await cp.scrollIntoViewIfNeeded(); await sleep(600); await cp.screenshot({ path: path.join(OUT, 'cam-copies.png') }); console.log('saved cam-copies'); }
      await api('PUT', '/api/statuspage', { on: true, title: 'Family Movies', note: 'Plex restarts tonight at 11 for an update.' });
      await ctx.close();
      const anon2 = await browser.newContext({ viewport: { width: 760, height: 900 }, colorScheme: 'dark' }), sp = await anon2.newPage();
      await sleep(4000); await sp.goto(BASE + '/status'); await shot(sp, 'status-page'); await anon2.close();
    }

    // Newer features: what is on its way to the library, festival rows, scores and Catch me up, folded settings,
    // seeding goals and the ratio keeper, gaps in shows, Switch profile, the monthly report and Surprise me.
    {
      const { ctx, page } = await open('aurora'), api = (m, u, data) => ctx.request.fetch(BASE + u, { method: m, data });
      const el = async (sel, name) => { const l = page.locator(sel).first(); if (!(await l.count())) { console.log('skipped', name); return; } await l.scrollIntoViewIfNeeded(); await sleep(700); await l.screenshot({ path: path.join(OUT, name + '.png') }); console.log('saved', name); };
      const close = () => page.evaluate(() => document.querySelectorAll('.ov').forEach(o => o.close && o.close()));
      await api('PUT', '/api/watchsettings', { switcher: true, kidsNoPin: true, festivals: true, newSeason: { on: true, auto: true } });
      await api('PUT', '/api/me/spoilers', { on: true });
      await go(page, '/dashboard'); await sleep(1500); await el('#fest', 'festival-row'); await el('#pipeh', 'on-the-way-home');
      await go(page, '/on-the-way'); await sleep(1500); await shot(page, 'on-the-way');
  await go(page, '/box-office'); await sleep(2000); await shot(page, 'box-office');
  await go(page, '/film-news'); await sleep(2000); await shot(page, 'film-news');
      await go(page, '/library'); await page.locator('#g [data-v]').first().click(); await sleep(2500); await shot(page, 'show-page');
      const cu = page.locator('#lcu'); if (await cu.count()) { await cu.click(); await shot(page, 'catch-me-up'); await close(); }
      await go(page, '/settings/rules'); await sleep(1500); await shot(page, 'download-rules');
      for (const [h, name] of [['Remove after the tracker', 'seeding-goals'], ['Ratio keeper', 'ratio-keeper'], ['Freeleech hunter', 'freeleech'], ['Space rules', 'leaving-soon']]) {
        const f = page.locator('.fold').filter({ has: page.locator('h3', { hasText: new RegExp('^\\s*' + h) }) }).first(); if (!(await f.count())) { console.log('skipped', name); continue; }
        await f.locator('.foldh').click(); await sleep(900); await f.scrollIntoViewIfNeeded(); await sleep(500); await f.screenshot({ path: path.join(OUT, name + '.png') }); console.log('saved', name);
        await f.locator('.foldh').click();
      }
      await go(page, '/settings/users'); await sleep(1500); await el('#wsp', 'shared-screens');
      await go(page, '/wanted'); await sleep(800); const g = page.locator('#wk [data-k="gaps"]'); if (await g.count()) { await g.click(); await shot(page, 'gaps'); }
      await go(page, '/dashboard'); await page.evaluate(() => typeof surprise === 'function' && surprise()); await shot(page, 'surprise-me'); await close();
      await page.evaluate(() => typeof reportOpen === 'function' && reportOpen()); await shot(page, 'monthly-report'); await close();
      await page.evaluate(() => typeof switchProfile === 'function' && switchProfile()); await shot(page, 'switch-profile'); await close();
      await ctx.close();
    }

    // Phone: the menu sheet.
    const ph = await open('aurora', { phone: true }); await go(ph.page, '/dashboard'); await ph.page.click('#dm'); await shot(ph.page, 'phone-menu'); await ph.ctx.close();
    await browser.close();
  } finally { ui.kill(); }
})().catch(e => { console.error(e); process.exit(1); });
