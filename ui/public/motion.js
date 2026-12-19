// GoatMediaStackarr: motion and polish for every style (Appearance → Motion: Full, Gentle or Off).
// - Pages slide into place when you change tab (the browser's View Transitions where it has them).
// - Cards and sections rise in as a page opens and as you scroll down to them, one after another.
// - A thin bar at the top while the server is answering; buttons ripple where you press them.
// - A soft light follows the pointer across cards; a "back to top" button once you are far down.
// - Pull down at the top of a page on a phone to load it again.
// Everything here only decorates: the page works the same with it off, and "reduce motion" on the device turns it off.
(function () {
  'use strict';
  const root = document.documentElement;
  const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const level = () => { let u = {}; try { u = JSON.parse(localStorage.getItem('mh-ui') || '{}'); } catch {} return u.motion || (reduce() ? 'off' : 'full'); };
  const apply = () => { root.dataset.motion = level(); };
  apply();
  window.addEventListener('storage', apply);
  const on = () => root.dataset.motion !== 'off';
  const full = () => root.dataset.motion === 'full';
  window.Motion = { apply, level };

  // ---------- The bar at the top while the server answers (shown only for calls slower than a moment) ----------
  const bar = document.createElement('div'); bar.id = 'mbar'; bar.setAttribute('aria-hidden', 'true');
  document.addEventListener('DOMContentLoaded', () => document.body.append(bar));
  let busy = 0, showT = 0, doneT = 0;
  const start = () => { busy++; clearTimeout(doneT); if (busy === 1) showT = setTimeout(() => { bar.className = 'go'; }, 160); };
  const stop = () => { busy = Math.max(0, busy - 1); if (busy) return; clearTimeout(showT); if (bar.className === 'go') { bar.className = 'end'; doneT = setTimeout(() => { bar.className = ''; }, 450); } };
  const wrapApi = () => {
    if (typeof window.api !== 'function' || window.api.__m) return;
    const orig = window.api;
    const w = async function (url, method, body) { const quiet = /\/api\/(live|pipeline|feed|notifications|now)\b/.test(String(url)); if (!quiet) start(); try { return await orig(url, method, body); } finally { if (!quiet) stop(); } };
    Object.assign(w, orig); w.__m = true; window.api = w;
  };

  // ---------- Page changes: a cross-fade and a small rise, through View Transitions when the browser has them ----------
  let lastTab = null;
  const wrapRender = () => {
    if (typeof window.render !== 'function' || window.render.__m) return;
    const orig = window.render;
    const w = function () {
      let cur; try { /* global tab, stSub */ cur = (typeof tab !== 'undefined' ? tab : '') + '/' + (typeof stSub !== 'undefined' ? stSub : ''); } catch { cur = null; }
      const changed = cur !== lastTab; lastTab = cur;
      if (changed) fresh();
      if (changed && on() && document.startViewTransition && !document.hidden) { try { document.startViewTransition(() => orig.apply(this, arguments)); return; } catch {} }
      return orig.apply(this, arguments);
    };
    w.__m = true; window.render = w;
  };

  // ---------- Rising in: what appears while a page opens (and later when scrolled to) ----------
  let freshUntil = 0;
  const fresh = () => { freshUntil = Date.now() + 1400; };
  const SEL = '.panel,.card,.tile,.box,.cn-card,.ppr,.uc,.np,.stc,.grid > *,.cn-rs > *,tbody > tr';
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => {
    for (const e of es) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.04 }) : null;
  const mark = el => {
    if (!io || !on() || el.classList.contains('rv') || el.closest('.dlg .rv-no,#toasts')) return;
    el.classList.add('rv');
    const sibs = el.parentElement ? [...el.parentElement.children].indexOf(el) : 0;
    el.style.setProperty('--rvi', Math.min(sibs, 14));
    io.observe(el);
  };
  const scan = node => {
    if (Date.now() > freshUntil || node.nodeType !== 1) return;
    if (node.matches && node.matches(SEL)) mark(node);
    node.querySelectorAll && node.querySelectorAll(SEL).forEach(mark);
  };
  const mo = new MutationObserver(ms => { if (Date.now() > freshUntil) return; for (const m of ms) m.addedNodes.forEach(scan); });

  // ---------- Ripple where a button is pressed ----------
  document.addEventListener('pointerdown', e => {
    if (!on()) return;
    const b = e.target.closest && e.target.closest('button:not(.lnk):not(:disabled),.btn,.nv,.cn-card,.ppr');
    if (!b || b.closest('.tgl')) return;
    const r = b.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2, i = document.createElement('i');
    i.className = 'rpl'; i.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
    if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
    b.classList.add('rplh'); b.append(i); setTimeout(() => i.remove(), 650);
  }, { passive: true });

  // ---------- A soft light that follows the pointer across cards ----------
  let raf = 0, last = null;
  document.addEventListener('pointermove', e => {
    if (!full() || e.pointerType !== 'mouse') return;
    last = e; if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0; const t = last.target.closest && last.target.closest('.panel,.tile,.card,.box,.uc,.np');
      if (!t) return; const r = t.getBoundingClientRect();
      t.style.setProperty('--mx', (last.clientX - r.left) + 'px'); t.style.setProperty('--my', (last.clientY - r.top) + 'px'); t.classList.add('glow');
    });
  }, { passive: true });

  // ---------- Back to top ----------
  const top = document.createElement('button'); top.type = 'button'; top.id = 'mtop'; top.title = 'Back to top'; top.setAttribute('aria-label', 'Back to top');
  top.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
  top.onclick = () => window.scrollTo({ top: 0, behavior: on() ? 'smooth' : 'auto' });
  let topShown = false;
  window.addEventListener('scroll', () => { const s = window.scrollY > 900; if (s !== topShown) { topShown = s; top.classList.toggle('on', s); } }, { passive: true });

  // ---------- Pull down at the top on a phone to load the page again ----------
  let py = null, pd = 0; const pull = document.createElement('div'); pull.id = 'mpull'; pull.setAttribute('aria-hidden', 'true');
  pull.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/></svg>';
  document.addEventListener('touchstart', e => { py = window.scrollY <= 0 && !document.querySelector('.ov') && e.touches.length === 1 ? e.touches[0].clientY : null; pd = 0; }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (py == null) return; pd = Math.max(0, Math.min(120, (e.touches[0].clientY - py) * 0.5));
    pull.style.setProperty('--pd', pd + 'px'); pull.classList.toggle('on', pd > 8); pull.classList.toggle('ready', pd > 70);
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (py == null) return; py = null;
    if (pd > 70 && typeof window.render === 'function') { pull.classList.add('spin'); try { if (navigator.vibrate) navigator.vibrate(12); } catch {} lastTab = null; window.render(); setTimeout(() => pull.classList.remove('spin', 'on', 'ready'), 700); }
    else pull.classList.remove('on', 'ready');
    pull.style.setProperty('--pd', '0px');
  }, { passive: true });

  // ---------- Toasts and dialogs: in and out with a little spring ----------
  const toastOut = new MutationObserver(ms => { for (const m of ms) m.addedNodes.forEach(n => { if (n.classList && n.classList.contains('toast') && on()) n.classList.add('tin'); }); });

  document.addEventListener('DOMContentLoaded', () => {
    document.body.append(top, pull);
    const m = document.getElementById('m') || document.body;
    mo.observe(document.body, { childList: true, subtree: true });
    const t = document.getElementById('toasts'); if (t) toastOut.observe(t, { childList: true });
    fresh(); setTimeout(() => document.querySelectorAll(SEL).forEach(mark), 50);
    wrapApi(); wrapRender();
    void m;
  });
  // The page's own functions are defined in a later script: wrapped once they exist.
  window.addEventListener('load', () => { wrapApi(); wrapRender(); });
})();
