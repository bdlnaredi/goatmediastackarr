// The web page's player: movies and episodes from Plex, Jellyfin or Emby, played right in the page.
// Loaded only when something plays (index.html: playHere). Plex or Jellyfin makes a copy every browser can play
// (H.264 and AAC, as HLS) in the size picked, or the original file plays when the browser can.
//
// The time bar is the whole title: a smaller copy starts where playing started ([from]), so a jump before that, or
// far past what is ready, starts the copy again there. Where you stopped is kept per title (on this browser) and
// offered next time. Skip intro, skip credits and the next episode come from the media server's markers.
/* global Hls */
(() => {
  'use strict';
  const fmt = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  const QUAL = [['1080', '1080p'], ['720', '720p'], ['480', '480p'], ['orig', 'Original']];
  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }, del: k => { try { localStorage.removeItem(k); } catch {} } };
  let hlsP = null;
  const hlsLib = () => hlsP || (hlsP = new Promise((ok, no) => { if (window.Hls) return ok(window.Hls); const s = document.createElement('script'); s.src = '/vendor/hls.min.js'; s.onload = () => ok(window.Hls); s.onerror = () => { hlsP = null; no(new Error('The player could not load')); }; document.head.append(s); }));

  const CSS = `
#goat-player{position:fixed;inset:0;z-index:2147483000;background:#000;color:#fff;font:14px/1.3 system-ui,sans-serif;user-select:none;-webkit-user-select:none}
#goat-player video{position:absolute;inset:0;width:100%;height:100%;background:#000;object-fit:contain}
#goat-player.idle{cursor:none}#goat-player.idle .gp-top,#goat-player.idle .gp-bot{opacity:0;pointer-events:none}
.gp-top,.gp-bot{position:absolute;left:0;right:0;padding:14px 18px;transition:opacity .25s;display:flex;gap:10px;align-items:center}
.gp-top{top:0;background:linear-gradient(#000c,#0000)}.gp-bot{bottom:0;flex-direction:column;align-items:stretch;background:linear-gradient(#0000,#000d)}
.gp-t{flex:1;min-width:0}.gp-t b{display:block;font-size:17px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.gp-t span{opacity:.75}
#goat-player button{all:unset;background:none!important;border:0!important;box-shadow:none!important;box-sizing:border-box;color:#fff;cursor:pointer;padding:7px;border-radius:9px;display:inline-flex;align-items:center;gap:6px;font:inherit;line-height:1.2}
#goat-player button:hover,#goat-player button:focus-visible{background:#ffffff22!important;outline:none}#goat-player button:disabled{opacity:.35;cursor:default}
#goat-player svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.gp-row{display:flex;align-items:center;gap:4px}.gp-row .sp{flex:1}
.gp-time{font-variant-numeric:tabular-nums;opacity:.9;padding:0 6px;white-space:nowrap}
.gp-bar{position:relative;height:18px;cursor:pointer;touch-action:none}
.gp-bar i{position:absolute;left:0;top:7px;height:4px;border-radius:2px}
.gp-bar .tr{right:0;background:#ffffff33}.gp-bar .bf{background:#ffffff66}.gp-bar .pl{background:var(--acc,#e5a00d)}
.gp-bar .mk{background:#ffffffaa;height:4px;width:2px}
.gp-bar .kn{position:absolute;top:3px;width:12px;height:12px;margin-left:-6px;border-radius:50%;background:#fff;transform:scale(0);transition:transform .1s}
.gp-bar:hover .kn,.gp-bar.drag .kn{transform:scale(1)}.gp-bar:hover i,.gp-bar.drag i{top:6px;height:6px}
.gp-tip{position:absolute;bottom:22px;transform:translateX(-50%);background:#000c;padding:3px 7px;border-radius:6px;font-size:12px;display:none;pointer-events:none}
.gp-bar:hover .gp-tip,.gp-bar.drag .gp-tip{display:block}
.gp-vol{width:80px;accent-color:#fff}
.gp-menu{position:absolute;bottom:78px;right:18px;max-height:calc(100% - 140px);overflow:auto;background:#161616ee;border-radius:12px;padding:6px;min-width:150px;display:none;flex-direction:column}
.gp-menu.on{display:flex}.gp-menu b{padding:6px 10px;opacity:.6;font-size:12px;font-weight:600}
#goat-player .gp-menu button{justify-content:space-between;width:100%}.gp-menu button[aria-checked=true]::after{content:'✓'}
.gp-mid{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none}
.gp-spin{width:54px;height:54px;border:4px solid #ffffff33;border-top-color:#fff;border-radius:50%;animation:gpspin 1s linear infinite;display:none}
#goat-player.wait .gp-spin{display:block}@keyframes gpspin{to{transform:rotate(360deg)}}
.gp-msg{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#000d;padding:18px 22px;border-radius:14px;text-align:center;max-width:min(460px,90vw);display:none}
.gp-msg.on{display:block}.gp-msg p{margin:0 0 12px}.gp-msg .gp-acts{display:flex;gap:8px;justify-content:center;flex-wrap:wrap}
#goat-player .gp-msg button,#goat-player .gp-skip{background:#ffffff26!important;padding:9px 16px;border-radius:10px}#goat-player .gp-msg button.pri,#goat-player .gp-skip{background:#fff!important;color:#000}
#goat-player .gp-msg button.pri:hover,#goat-player .gp-skip:hover,#goat-player .gp-msg button.pri:focus-visible{background:#ddd!important}
#goat-player .gp-skip{position:absolute;right:24px;bottom:110px;display:none;font-weight:600}#goat-player .gp-skip.on{display:inline-flex}
.gp-flash{position:absolute;padding:10px 14px;background:#0009;border-radius:12px;font-weight:600;opacity:0;transition:opacity .4s}
.gp-flash.on{opacity:1;transition:none}
@media (max-width:640px){.gp-vol,.gp-hide-s{display:none}.gp-top,.gp-bot{padding:10px}}`;

  const I = {
    play: '<path d="M7 5l12 7-12 7z"/>', pause: '<path d="M8 5v14M16 5v14"/>', back: '<path d="M15 18l-6-6 6-6"/>',
    rw: '<path d="M11 17l-5-5 5-5M18 17l-5-5 5-5"/>', ff: '<path d="M13 17l5-5-5-5M6 17l5-5-5-5"/>',
    prev: '<path d="M6 5v14M18 6l-9 6 9 6z"/>', next: '<path d="M18 5v14M6 6l9 6-9 6z"/>',
    vol: '<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/>', mute: '<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M17 9l5 6M22 9l-5 6"/>',
    set: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    pip: '<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="12" width="7" height="5" rx="1"/>',
    full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', unfull: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  };
  const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;

  /**
   * x: { sid, key, title, sub }   deps: { api, T, toast }
   * Returns nothing; the player closes itself (Esc, Back, the close button).
   */
  function open(x, deps) {
    const { api } = deps, T = deps.T || (s => s);
    if (!document.getElementById('gp-css')) { const st = document.createElement('style'); st.id = 'gp-css'; st.textContent = CSS; document.head.append(st); }
    const back = document.activeElement;
    const el = document.createElement('div'); el.id = 'goat-player'; el.className = 'gp wait'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.tabIndex = -1;
    el.innerHTML = `<video playsinline preload="auto"></video>
      <div class="gp-mid"><div class="gp-spin"></div></div>
      <div class="gp-flash" style="left:50%;top:40%;transform:translateX(-50%)"></div>
      <div class="gp-top"><button data-a="close" aria-label="${T('Close')}" title="${T('Close')} (Esc)">${svg('back')}</button>
        <div class="gp-t"><b></b><span></span></div></div>
      <button class="gp-skip" data-a="skip"></button>
      <div class="gp-msg" role="alert"></div>
      <div class="gp-menu" role="menu"></div>
      <div class="gp-bot">
        <div class="gp-bar" role="slider" tabindex="0" aria-label="${T('Position')}"><i class="tr"></i><i class="bf"></i><i class="pl"></i><span class="kn"></span><span class="gp-tip"></span></div>
        <div class="gp-row">
          <button data-a="prev" aria-label="${T('Previous episode')}" title="${T('Previous episode')}" class="gp-hide-s">${svg('prev')}</button>
          <button data-a="rw" aria-label="${T('Back 10 seconds')}" title="${T('Back 10 seconds')} (←)">${svg('rw')}</button>
          <button data-a="pp" aria-label="${T('Play')}" title="${T('Play')} / ${T('Pause')} (Space)">${svg('play')}</button>
          <button data-a="ff" aria-label="${T('Forward 30 seconds')}" title="${T('Forward 30 seconds')} (→)">${svg('ff')}</button>
          <button data-a="next" aria-label="${T('Next episode')}" title="${T('Next episode')} (N)">${svg('next')}</button>
          <button data-a="mute" aria-label="${T('Sound')}" title="${T('Sound')} (M)">${svg('vol')}</button><input class="gp-vol" type="range" min="0" max="1" step="0.05" aria-label="${T('Volume')}">
          <span class="gp-time">0:00 / 0:00</span><span class="sp"></span>
          <button data-a="menu" aria-label="${T('Quality and speed')}" title="${T('Quality and speed')}" aria-haspopup="menu">${svg('set')}<span class="gp-q gp-hide-s"></span></button>
          <button data-a="pip" aria-label="${T('Picture in picture')}" title="${T('Picture in picture')}" class="gp-hide-s">${svg('pip')}</button>
          <button data-a="full" aria-label="${T('Full screen')}" title="${T('Full screen')} (F)">${svg('full')}</button>
        </div></div>`;
    document.body.append(el);
    const $ = s => el.querySelector(s), v = $('video'), bar = $('.gp-bar'), msg = $('.gp-msg'), menu = $('.gp-menu'), skipB = $('.gp-skip'), flashEl = $('.gp-flash');

    // ---- state ----
    let cur = { ...x }, q = store.get('mh-play-q') || '1080', speed = 1, hls = null, link = null, base = 0, total = 0, marks = [], around = { prev: null, next: null };
    let ticket = '', closed = false, retried = false, countdown = null, idleT = null, saveT = 0;
    if (!QUAL.some(z => z[0] === q)) q = '1080';
    const vol = +store.get('mh-play-vol'); v.volume = Number.isFinite(vol) && store.get('mh-play-vol') != null ? Math.min(1, Math.max(0, vol)) : 1; v.muted = store.get('mh-play-muted') === '1';
    const posKey = () => `mh-pos:${cur.sid}:${cur.key}`;
    const now = () => base + (v.currentTime || 0);                  // seconds into the whole title
    const length = () => total || (Number.isFinite(v.duration) ? base + v.duration : 0);
    const flash = t => { flashEl.textContent = t; flashEl.classList.add('on'); clearTimeout(flash.t); flash.t = setTimeout(() => flashEl.classList.remove('on'), 50); };
    const say = (text, acts = []) => {
      if (!text) { msg.classList.remove('on'); msg.innerHTML = ''; return; }
      msg.innerHTML = `<p></p><div class="gp-acts">${acts.map((a, i) => `<button data-i="${i}" class="${a.pri ? 'pri' : ''}">${a.label}</button>`).join('')}</div>`;
      msg.querySelector('p').textContent = text; msg.classList.add('on');
      msg.querySelectorAll('button').forEach(b => { b.onclick = e => { e.stopPropagation(); say(''); acts[+b.dataset.i].go(); }; });
      const f = msg.querySelector('button.pri') || msg.querySelector('button'); if (f) f.focus();
    };
    const setTitle = () => { $('.gp-t b').textContent = cur.title || ''; $('.gp-t span').textContent = cur.sub || ''; $('.gp-q').textContent = (QUAL.find(z => z[0] === q) || [])[1] || '';
      if ('mediaSession' in navigator) try { navigator.mediaSession.metadata = new MediaMetadata({ title: cur.sub || cur.title || '', artist: cur.sub ? cur.title : '' }); } catch {} };

    // ---- where you stopped ----
    const savePos = (force) => {
      if (!link || closed && !force) return;
      const p = now(), L = length();
      if (p < 30 || (L && p > L * 0.95)) store.del(posKey()); else store.set(posKey(), String(Math.floor(p)));
    };

    // ---- the stream ----
    const stopStream = () => {
      if (ticket) { const u = `/api/play/${ticket}/stop`; try { navigator.sendBeacon ? navigator.sendBeacon(u) : fetch(u, { method: 'POST', keepalive: true }); } catch {} ticket = ''; }
      if (hls) { try { hls.destroy(); } catch {} hls = null; }
      try { v.pause(); } catch {} v.removeAttribute('src'); try { v.load(); } catch {}
    };
    async function start(from) {
      say(''); el.classList.add('wait');
      const play = !v.paused || !link;
      stopStream();
      try {
        const r = await api('/api/play', 'POST', { sid: cur.sid, key: cur.key, q, title: cur.title || '', sub: cur.sub || '', from: Math.floor(from || 0), client: 'web' });
        if (closed) return;
        link = r; total = r.duration || 0; marks = r.markers || []; drawMarks();
        ticket = (String(r.url).match(/\/api\/play\/([a-f0-9]{48})\//) || [])[1] || '';
        base = r.hls ? (r.from || 0) : 0;
        const H = r.hls ? await hlsLib().catch(() => null) : null;
        if (r.hls && H && H.isSupported()) {
          hls = new H({ enableWorker: false, startPosition: 0, maxBufferLength: 40, backBufferLength: 60, manifestLoadingMaxRetry: 6, manifestLoadingRetryDelay: 1500, levelLoadingMaxRetry: 6, fragLoadingMaxRetry: 6 });
          hls.on(H.Events.ERROR, (e, d) => { if (!d || !d.fatal) return;
            if (d.type === H.ErrorTypes.MEDIA_ERROR) { try { hls.recoverMediaError(); return; } catch {} }
            failed(d.details || d.type); });
          hls.loadSource(r.url); hls.attachMedia(v);
        } else if (r.hls && !v.canPlayType('application/vnd.apple.mpegurl')) throw new Error(T('This browser cannot play it here. Open it in Plex or Jellyfin.'));
        else { v.src = r.url; if (!r.hls && r.from) v.addEventListener('loadedmetadata', () => { v.currentTime = r.from; }, { once: true }); }
        v.playbackRate = speed;
        if (play) v.play().catch(() => { el.classList.remove('wait'); showUi(); });
        setTitle(); loadAround();
      } catch (e) {
        el.classList.remove('wait');
        // Screen time, bedtime, a profile that may not play it: what the server said, and close.
        say(e.message || T('It could not be played'), [{ label: T('Try again'), pri: true, go: () => start(from) }, { label: T('Close'), go: close }]);
      }
    }
    function failed(why) {
      if (closed) return;
      // Once, quietly: the copy is started again where it was (Plex ends a copy left paused for a long while).
      if (!retried) { retried = true; const at = now(); start(at); return; }
      el.classList.remove('wait');
      if (q === 'orig') { say(T('This browser cannot play the original file.'), [{ label: '1080p', pri: true, go: () => { q = '1080'; start(now()); } }, { label: T('Close'), go: close }]); return; }
      say(T('It stopped playing') + (why ? ` (${why})` : ''), [{ label: T('Try again'), pri: true, go: () => { retried = false; start(now()); } }, { label: T('Close'), go: close }]);
    }
    v.addEventListener('error', () => { if (!hls && link) failed(v.error ? 'code ' + v.error.code : ''); });

    // Jumping: inside the copy that is playing when it can; before it (or far past what is ready) it starts again there.
    function seek(to) {
      const L = length(); to = Math.max(0, L ? Math.min(to, L - 1) : to);
      const rel = to - base;
      let inside = rel >= 0;
      if (inside && hls && Number.isFinite(v.duration)) inside = rel <= v.duration - 2;
      if (inside && hls) { let ahead = true; for (let i = 0; i < v.buffered.length; i++) if (rel >= v.buffered.start(i) - 1 && rel <= v.buffered.end(i) + 1) ahead = false; if (ahead && rel - (v.currentTime || 0) > 300) inside = false; }
      if (inside) { v.currentTime = rel; draw(); } else { el.classList.add('wait'); start(to); }
      showUi();
    }

    // ---- episodes either side ----
    async function loadAround() {
      around = { prev: null, next: null }; navBtns();
      try { around = await api(`/api/play/around?sid=${encodeURIComponent(cur.sid)}&key=${encodeURIComponent(cur.key)}`); } catch {}
      navBtns();
    }
    const navBtns = () => { $('[data-a=prev]').disabled = !around.prev && now() < 5; $('[data-a=next]').disabled = !around.next;
      $('[data-a=prev]').style.display = $('[data-a=next]').style.display = around.prev || around.next ? '' : 'none'; };
    function go(ep) {
      if (!ep) return; savePos(true); cancelCountdown();
      cur = { sid: cur.sid, key: ep.key, title: ep.title || cur.title, sub: ep.sub || '' }; link = null; base = 0; total = 0; retried = false;
      const at = +store.get(posKey()) || 0; start(at);
    }

    // ---- drawing ----
    function draw() {
      const L = length(), p = now();
      $('.gp-time').textContent = `${fmt(p)} / ${fmt(L)}`;
      const pc = L ? Math.min(100, p / L * 100) : 0;
      $('.pl').style.width = pc + '%'; $('.kn').style.left = pc + '%';
      let be = 0; for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime + 1) be = Math.max(be, v.buffered.end(i));
      $('.bf').style.left = L ? (base / L * 100) + '%' : '0'; $('.bf').style.width = L ? Math.max(0, Math.min(100, (base + be) / L * 100) - base / L * 100) + '%' : '0';
      bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', String(Math.floor(L))); bar.setAttribute('aria-valuenow', String(Math.floor(p))); bar.setAttribute('aria-valuetext', fmt(p));
      $('[data-a=pp]').innerHTML = svg(v.paused ? 'play' : 'pause'); $('[data-a=pp]').setAttribute('aria-label', v.paused ? T('Play') : T('Pause'));
      $('[data-a=mute]').innerHTML = svg(v.muted || !v.volume ? 'mute' : 'vol'); $('.gp-vol').value = v.muted ? 0 : v.volume;
      $('[data-a=full]').innerHTML = svg(document.fullscreenElement ? 'unfull' : 'full');
      // Skip intro / skip credits (or the next episode, at the credits).
      const m = marks.find(z => p >= z.start && p < z.end - 1);
      if (m && !countdown) { skipB.textContent = m.type === 'intro' ? T('Skip intro') : around.next ? T('Next episode') : T('Skip credits'); skipB.dataset.to = String(m.end); skipB.dataset.next = m.type === 'credits' && around.next ? '1' : ''; skipB.classList.add('on'); }
      else if (!countdown) skipB.classList.remove('on');
      if ('mediaSession' in navigator && L && navigator.mediaSession.setPositionState) try { navigator.mediaSession.setPositionState({ duration: L, position: Math.min(p, L), playbackRate: v.playbackRate || 1 }); } catch {}
    }
    function drawMarks() { bar.querySelectorAll('.mk').forEach(e => e.remove()); const L = total; if (!L) return;
      for (const m of marks) { const i = document.createElement('i'); i.className = 'mk'; i.style.left = (m.start / L * 100) + '%'; bar.append(i); } }

    // ---- controls hide while playing ----
    function showUi() { el.classList.remove('idle'); clearTimeout(idleT); if (!v.paused && !menu.classList.contains('on') && !msg.classList.contains('on')) idleT = setTimeout(() => el.classList.add('idle'), 3000); }
    el.addEventListener('mousemove', showUi); el.addEventListener('touchstart', showUi, { passive: true });

    // ---- the menu: quality and speed ----
    function drawMenu() {
      menu.innerHTML = `<b>${T('Quality')}</b>${QUAL.map(([k, n]) => `<button role="menuitemradio" aria-checked="${k === q}" data-q="${k}">${n === 'Original' ? T('Original') : n}</button>`).join('')}
        <b>${T('Speed')}</b>${SPEEDS.map(s => `<button role="menuitemradio" aria-checked="${s === speed}" data-s="${s}">${s === 1 ? T('Normal') : s + '×'}</button>`).join('')}`;
      menu.querySelectorAll('[data-q]').forEach(b => { b.onclick = () => { menu.classList.remove('on'); if (b.dataset.q === q) return; q = b.dataset.q; store.set('mh-play-q', q); start(now()); }; });
      menu.querySelectorAll('[data-s]').forEach(b => { b.onclick = () => { speed = +b.dataset.s; v.playbackRate = speed; menu.classList.remove('on'); flash(speed + '×'); }; });
    }

    // ---- the time bar: click, drag, keys ----
    const at = e => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, ((e.touches ? e.touches[0].clientX : e.clientX) - r.left) / r.width)) * length(); };
    bar.addEventListener('mousemove', e => { const r = bar.getBoundingClientRect(), tip = $('.gp-tip'); tip.textContent = fmt(at(e)); tip.style.left = (e.clientX - r.left) + 'px'; });
    bar.addEventListener('pointerdown', e => {
      e.preventDefault(); bar.classList.add('drag'); bar.setPointerCapture(e.pointerId); let to = at(e);
      const mv = ev => { to = at(ev); const L = length(); if (L) { $('.pl').style.width = (to / L * 100) + '%'; $('.kn').style.left = (to / L * 100) + '%'; $('.gp-time').textContent = `${fmt(to)} / ${fmt(L)}`; }
        const r = bar.getBoundingClientRect(), tip = $('.gp-tip'); tip.textContent = fmt(to); tip.style.left = (ev.clientX - r.left) + 'px'; };
      const up = () => { bar.classList.remove('drag'); bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); seek(to); };
      bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
    });

    // ---- buttons ----
    const toggle = () => { if (v.paused) v.play().catch(() => {}); else v.pause(); };
    const full = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else (el.requestFullscreen ? el.requestFullscreen() : Promise.reject()).catch(() => { if (v.webkitEnterFullscreen) v.webkitEnterFullscreen(); }); };
    el.addEventListener('click', e => {
      const b = e.target.closest('button[data-a]');
      if (!b) { if (e.target === v || e.target.classList.contains('gp-mid')) { if (menu.classList.contains('on')) menu.classList.remove('on'); else if (matchMedia('(pointer:coarse)').matches && el.classList.contains('idle')) showUi(); else toggle(); } return; }
      const a = b.dataset.a;
      if (a === 'close') close();
      else if (a === 'pp') toggle();
      else if (a === 'rw') { seek(now() - 10); flash('−10s'); }
      else if (a === 'ff') { seek(now() + 30); flash('+30s'); }
      else if (a === 'prev') { if (now() > 5 || !around.prev) seek(0); else go(around.prev); }
      else if (a === 'next') go(around.next);
      else if (a === 'mute') { v.muted = !v.muted; if (!v.muted && !v.volume) v.volume = 0.5; }
      else if (a === 'menu') { drawMenu(); menu.classList.toggle('on'); showUi(); }
      else if (a === 'pip') { if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {}); else if (v.requestPictureInPicture) v.requestPictureInPicture().catch(() => {}); }
      else if (a === 'full') full();
      else if (a === 'skip') { if (countdown) { go(around.next); return; } if (skipB.dataset.next) go(around.next); else seek(+skipB.dataset.to); }
    });
    v.addEventListener('dblclick', full);
    $('.gp-vol').addEventListener('input', e => { v.volume = +e.target.value; v.muted = !v.volume; });
    if (!document.pictureInPictureEnabled) $('[data-a=pip]').style.display = 'none';

    // ---- keys ----
    const key = e => {
      if (closed || e.target.closest && e.target.closest('input,select,textarea')) return;
      const k = e.key; let used = true;
      if (k === 'Escape') { if (menu.classList.contains('on')) menu.classList.remove('on'); else if (!document.fullscreenElement) close(); else used = false; }
      else if (k === ' ' || k === 'k' || k === 'K') toggle();
      else if (k === 'ArrowLeft' || k === 'j' || k === 'J') { seek(now() - 10); flash('−10s'); }
      else if (k === 'ArrowRight' || k === 'l' || k === 'L') { seek(now() + (k === 'ArrowRight' ? 10 : 30)); flash(k === 'ArrowRight' ? '+10s' : '+30s'); }
      else if (k === 'ArrowUp') { v.muted = false; v.volume = Math.min(1, v.volume + 0.1); flash(Math.round(v.volume * 100) + '%'); }
      else if (k === 'ArrowDown') { v.volume = Math.max(0, v.volume - 0.1); flash(Math.round(v.volume * 100) + '%'); }
      else if (k === 'f' || k === 'F') full();
      else if (k === 'm' || k === 'M') v.muted = !v.muted;
      else if ((k === 'n' || k === 'N') && around.next) go(around.next);
      else if (k === 's' || k === 'S') { if (skipB.classList.contains('on')) skipB.click(); }
      else if (/^[0-9]$/.test(k)) seek(length() * (+k) / 10);
      else used = false;
      if (used) { e.preventDefault(); e.stopPropagation(); showUi(); }
    };
    document.addEventListener('keydown', key, true);

    // ---- the video's own events ----
    v.addEventListener('waiting', () => el.classList.add('wait'));
    v.addEventListener('playing', () => { el.classList.remove('wait'); retried = false; showUi(); });
    v.addEventListener('canplay', () => el.classList.remove('wait'));
    v.addEventListener('pause', () => { savePos(); draw(); showUi(); });
    v.addEventListener('play', () => { draw(); showUi(); });
    v.addEventListener('volumechange', () => { store.set('mh-play-vol', String(v.volume)); store.set('mh-play-muted', v.muted ? '1' : '0'); draw(); });
    v.addEventListener('timeupdate', () => { draw(); if (Date.now() - saveT > 10000) { saveT = Date.now(); savePos(); } navBtns(); });
    v.addEventListener('progress', draw);
    v.addEventListener('ended', () => {
      store.del(posKey());
      api('/api/play/done', 'POST', { sid: cur.sid, key: cur.key }).catch(() => {});
      if (!around.next) { say(T('Watched'), [{ label: T('Watch again'), go: () => start(0) }, { label: T('Close'), pri: true, go: close }]); return; }
      // The next episode starts by itself after a few seconds (unless cancelled).
      let n = 10; skipB.classList.add('on'); const tick = () => { skipB.textContent = `${T('Next episode')} · ${n}`; };
      tick(); countdown = setInterval(() => { n--; if (n <= 0) { cancelCountdown(); go(around.next); } else tick(); }, 1000);
      say(`${T('Next')}: ${around.next.sub || around.next.title}`, [{ label: T('Play now'), pri: true, go: () => go(around.next) }, { label: T('Cancel'), go: () => { cancelCountdown(); skipB.classList.remove('on'); } }]);
    });
    const cancelCountdown = () => { if (countdown) { clearInterval(countdown); countdown = null; } };
    document.addEventListener('fullscreenchange', draw);
    if ('mediaSession' in navigator) {
      const ms = navigator.mediaSession, h = (a, f) => { try { ms.setActionHandler(a, f); } catch {} };
      h('play', () => v.play()); h('pause', () => v.pause()); h('seekbackward', () => seek(now() - 10)); h('seekforward', () => seek(now() + 30));
      h('seekto', d => seek(d.seekTime)); h('nexttrack', () => go(around.next)); h('previoustrack', () => around.prev && go(around.prev));
    }
    const leave = () => savePos(true); window.addEventListener('pagehide', leave);

    function close() {
      if (closed) return; savePos(true); closed = true; cancelCountdown(); clearTimeout(idleT);
      stopStream();
      document.removeEventListener('keydown', key, true); document.removeEventListener('fullscreenchange', draw); window.removeEventListener('pagehide', leave);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
      if ('mediaSession' in navigator) for (const a of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'nexttrack', 'previoustrack']) try { navigator.mediaSession.setActionHandler(a, null); } catch {}
      el.remove(); if (back && back.focus && document.contains(back)) back.focus();
    }

    // ---- go: carry on from where you stopped, or from the start ----
    setTitle(); draw(); navBtns(); el.focus();
    const saved = +store.get(posKey()) || 0;
    if (saved > 30) { el.classList.remove('wait'); say(`${T('Carry on from')} ${fmt(saved)}?`, [{ label: T('Carry on'), pri: true, go: () => start(saved) }, { label: T('From the start'), go: () => start(0) }]); }
    else start(0);
  }

  window.GoatPlayer = { open, fmt };
})();
