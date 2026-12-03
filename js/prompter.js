// ─── Teleprompter ("Present" mode for a script) ─────────────────────────────
// Full-screen, one line at a time. Space / → / tap to advance, ← / tap the left
// edge to go back, "Show all" to read the whole script and jump anywhere.
(function () {
  const POS_KEY = 'sf_prompt_pos';
  const SCALE_KEY = 'sf_prompt_scale';
  let el = null;
  let steps = [];
  let idx = 0;
  let ideaId = null;
  let showAll = false;
  let wakeLock = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function store(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (e) { return fallback; }
  }
  function keep(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  // Each non-empty line becomes one or more steps (long lines split into
  // sentences). "[SECTION] note" lines become section labels, not steps.
  function parse(script) {
    const out = [];
    let section = '';
    (script || '').split('\n').forEach((raw) => {
      const line = raw.trim();
      if (!line) return;
      const head = line.match(/^\[([^\]]+)\]\s*(.*)$/);
      if (head) {
        section = head[1] + (head[2] ? ': ' + head[2] : '');
        return;
      }
      line.split(/(?<=[.!?…]["'”’)\]]?)\s+(?=\S)/).forEach((text) => {
        if (text.trim()) out.push({ text: text.trim(), section });
      });
    });
    return out;
  }

  function scale(delta) {
    const s = Math.min(1.8, Math.max(0.6, +(store(SCALE_KEY, 1) + delta).toFixed(2)));
    keep(SCALE_KEY, s);
    el.style.setProperty('--pr-scale', s);
  }

  function savePos() {
    const pos = store(POS_KEY, {});
    pos[ideaId] = idx;
    keep(POS_KEY, pos);
  }

  function go(n) {
    idx = Math.max(0, Math.min(steps.length, n));
    savePos();
    draw();
  }

  function draw() {
    const done = idx >= steps.length;
    const cur = steps[idx];
    const next = steps[idx + 1];
    const q = (s) => el.querySelector(s);

    q('.pr-count').textContent = done ? `${steps.length} / ${steps.length}` : `${idx + 1} / ${steps.length}`;
    q('.pr-section').textContent = done ? '' : cur.section;
    q('.pr-bar > div').style.width = `${(Math.min(idx + 1, steps.length) / steps.length) * 100}%`;
    q('[data-p=prev]').disabled = idx === 0;
    q('[data-p=next]').textContent = done ? 'Start over' : idx === steps.length - 1 ? 'Finish ›' : 'Next ›';

    const line = q('.pr-line');
    line.classList.remove('in');
    void line.offsetWidth; // restart the fade-in
    line.classList.add('in');
    line.classList.toggle('wrap', done);
    line.innerHTML = done ? `That's a wrap 🎬<small>Tap Start over to go again.</small>` : esc(cur.text);
    q('.pr-prev').textContent = !done && idx > 0 ? steps[idx - 1].text : '';

    q('.pr-next').classList.toggle('hidden', !next || done);
    q('.pr-next p').textContent = next ? next.text : '';
    q('.pr-next .lbl').textContent = next && next.section !== cur.section ? `Up next · ${next.section}` : 'Up next';

    if (showAll) drawAll();
  }

  function drawAll() {
    let section = null;
    let html = '';
    steps.forEach((s, n) => {
      if (s.section && s.section !== section) html += `<h4>${esc(s.section)}</h4>`;
      section = s.section;
      html += `<p data-jump="${n}" class="${n < idx ? 'done' : n === idx ? 'current' : ''}">${esc(s.text)}</p>`;
    });
    const all = el.querySelector('.pr-all');
    all.innerHTML = html + '<div class="pr-all-end">— end of script —</div>';
    const cur = all.querySelector('.current');
    if (cur) cur.scrollIntoView({ block: 'center' });
  }

  function toggleAll(force) {
    showAll = force === undefined ? !showAll : force;
    el.classList.toggle('show-all', showAll);
    el.querySelector('[data-p=all]').textContent = showAll ? 'Back to line' : 'Show all';
    if (showAll) drawAll();
  }

  function next() { if (idx >= steps.length) go(0); else go(idx + 1); }
  function prev() { go(idx - 1); }

  function onKey(e) {
    if (!el) return;
    const k = e.key;
    if (k === 'Escape') { e.preventDefault(); if (showAll) toggleAll(false); else close(); return; }
    if (k === 'a' || k === 'A') { e.preventDefault(); toggleAll(); return; }
    if (showAll) return; // let arrow keys scroll the full script
    if ([' ', 'ArrowRight', 'ArrowDown', 'PageDown', 'Enter'].includes(k)) { e.preventDefault(); next(); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) { e.preventDefault(); prev(); }
  }

  function onClick(e) {
    const btn = e.target.closest('[data-p]');
    const jump = e.target.closest('[data-jump]');
    if (jump) { idx = +jump.dataset.jump; toggleAll(false); go(idx); return; }
    if (!btn) return;
    btn.blur(); // so Space doesn't re-press the button
    const p = btn.dataset.p;
    if (p === 'exit') close();
    else if (p === 'next') next();
    else if (p === 'prev') prev();
    else if (p === 'all') toggleAll();
    else if (p === 'bigger') scale(0.1);
    else if (p === 'smaller') scale(-0.1);
    else if (p === 'restart') go(0);
    else if (p === 'stage') {
      // Tap the left quarter to go back, anywhere else to advance.
      const r = btn.getBoundingClientRect();
      if (e.clientX - r.left < r.width * 0.25) prev(); else next();
    }
  }

  async function holdScreen() {
    try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
  }
  function onVisible() { if (el && document.visibilityState === 'visible') holdScreen(); }

  // doc = { id, script } — id is only used to remember the reading position.
  function open(doc) {
    steps = parse(doc && doc.script);
    if (!steps.length) return false;
    ideaId = doc.id;
    const saved = store(POS_KEY, {})[ideaId];
    idx = typeof saved === 'number' && saved < steps.length ? saved : 0;
    showAll = false;

    el = document.createElement('div');
    el.className = 'prompter';
    el.style.setProperty('--pr-scale', store(SCALE_KEY, 1));
    el.innerHTML = `
      <div class="pr-top">
        <button class="pr-btn" data-p="exit" title="Exit (Esc)">✕</button>
        <div class="pr-meta"><span class="pr-section"></span><span class="pr-count"></span></div>
        <div class="pr-tools">
          <button class="pr-btn" data-p="restart" title="Back to the first line">⟲</button>
          <button class="pr-btn" data-p="smaller" title="Smaller text">A−</button>
          <button class="pr-btn" data-p="bigger" title="Bigger text">A+</button>
          <button class="pr-btn pr-all-btn" data-p="all" title="Show the whole script (A)">Show all</button>
        </div>
      </div>
      <div class="pr-bar"><div></div></div>
      <div class="pr-stage" data-p="stage">
        <div class="pr-prev"></div>
        <div class="pr-line"></div>
      </div>
      <div class="pr-all"></div>
      <div class="pr-bottom">
        <div class="pr-next"><span class="lbl">Up next</span><p></p></div>
        <div class="pr-nav">
          <button class="pr-btn" data-p="prev">‹ Back</button>
          <span class="pr-hint">Space or → for next · ← to go back · tap the left edge to go back</span>
          <button class="pr-btn pr-primary" data-p="next">Next ›</button>
        </div>
      </div>`;
    document.body.appendChild(el);
    document.body.classList.add('presenting');
    el.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVisible);
    holdScreen();
    draw();
    if (idx > 0 && window.SFToast) window.SFToast(`Picked up at line ${idx + 1} — ⟲ to restart`);
    return true;
  }

  function close() {
    if (!el) return;
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVisible);
    document.body.classList.remove('presenting');
    el.remove();
    el = null;
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }

  window.Prompter = { open, close, parse };
})();
