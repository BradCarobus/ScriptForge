// ─── Research tab ───────────────────────────────────────────────────────────
// Reference videos from other creators, scored by how much to lean on them.
// Shorts and long-form are kept apart; every score is recalculated on render
// because freshness decays daily. app.js calls Research.init(helpers).
(function () {
  const SOURCES = ['Home feed', 'Shorts scroll', 'Search', 'Outlier tool', 'Other'];
  const NICHES = ['Core', 'Adjacent'];
  const TAG_FIELDS = { short: ['hookTypes'], long: ['titlePatterns', 'thumbStyles'] };
  const TAG_LABELS = { hookTypes: 'Hook type', titlePatterns: 'Title pattern', thumbStyles: 'Thumbnail style' };
  const TAG_HINTS = { hookTypes: 'Challenge, Result-first, Question, Nobody does X…', titlePatterns: 'I tried X for N days, Why X…', thumbStyles: 'Face + text, Before/after, Gameplay…' };
  const RATINGS = {
    short: [['hookRating', 'Hook rating'], ['fitRating', 'Fit rating']],
    long: [['titleRating', 'Title rating'], ['thumbRating', 'Thumbnail rating'], ['structureRating', 'Structure rating']],
  };
  const SCORE_BY = [['title', 'Title'], ['thumb', 'Thumbnail'], ['structure', 'Structure']];
  const UI_KEY = 'sf_research_ui';

  let H = null; // helpers from app.js
  const ui = Object.assign({ type: 'short', sort: 'score', scoreBy: 'title', tag: '', source: '', niche: '', age: 'all' },
    (() => { try { return JSON.parse(localStorage.getItem(UI_KEY)) || {}; } catch (e) { return {}; } })());
  function saveUI() { try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (e) {} }

  // ── Maths ───────────────────────────────────────────────────────────────
  function num(v) { return v === '' || v == null || isNaN(+v) ? null : +v; }
  function rating(v) { const n = num(v); return n != null && n >= 1 && n <= 5 ? Math.round(n) : null; }
  function halfLives() {
    const r = (Store.settings().research) || {};
    return { short: num(r.hlShort) > 0 ? num(r.hlShort) : 30, long: num(r.hlLong) > 0 ? num(r.hlLong) : 180 };
  }
  function ageDays(r) {
    const t = r.postDate ? Date.parse(r.postDate) : r.addedAt;
    return t ? Math.max(0, (Date.now() - t) / 864e5) : null;
  }
  function calc(r) {
    const views = num(r.views);
    const den = num(r.typical) || num(r.subs); // fall back to subscribers
    const outlier = views != null && den ? views / den : null;
    const O = outlier == null ? null : Math.max(0, Math.log2(outlier));
    const age = ageDays(r);
    const F = age == null ? 1 : Math.pow(0.5, age / halfLives()[r.type === 'long' ? 'long' : 'short']);
    const s = (...ks) => {
      const rs = ks.map((k) => rating(r[k]));
      return O == null || rs.some((x) => x == null) ? null : O * F * rs.reduce((a, b) => a + b, 0);
    };
    return { outlier, O, F, age, score: s('hookRating', 'fitRating'), title: s('titleRating'), thumb: s('thumbRating'), structure: s('structureRating') };
  }
  function scoreOf(r, c) {
    if (r.type !== 'long') return c.score;
    return c[ui.scoreBy] !== undefined ? c[ui.scoreBy] : c.title;
  }

  // ── Formatting ──────────────────────────────────────────────────────────
  function ytId(url) {
    const m = String(url || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})/);
    return m ? m[1] : null;
  }
  function thumbFor(r) {
    if (r.type === 'long' && typeof r.thumbImg === 'string' && r.thumbImg.startsWith('data:image/')) return r.thumbImg;
    const id = ytId(r.url);
    return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
  }
  function fmtAge(d) {
    if (d == null) return 'no date';
    if (d < 1) return 'today';
    if (d < 60) return Math.floor(d) + 'd';
    if (d < 730) return Math.floor(d / 30.4) + 'mo';
    return Math.floor(d / 365) + 'y';
  }
  function fmtX(x) { return x == null ? '—' : (x >= 100 ? Math.round(x) : x >= 10 ? x.toFixed(1) : x.toFixed(2).replace(/0$/, '')) + '×'; }
  function fmtScore(s) { return s == null ? '—' : s >= 100 ? Math.round(s) : s.toFixed(1); }
  function label(r) { return (r.type === 'long' ? r.title : r.hook || r.topic) || r.title || r.topic || r.url || 'Untitled reference'; }
  function tagsOf(r) { return TAG_FIELDS[r.type === 'long' ? 'long' : 'short'].flatMap((f) => r[f] || []); }
  function allTags(field) {
    const set = new Set();
    Store.allResearch().forEach((r) => (r[field] || []).forEach((t) => set.add(t)));
    return [...set].sort((a, b) => a.localeCompare(b));
  }

  // ── List view ───────────────────────────────────────────────────────────
  function filtered() {
    const type = ui.type;
    const maxAge = ui.age === 'all' ? null : +ui.age;
    return Store.allResearch().filter((r) => (r.type || 'short') === type)
      .filter((r) => !ui.tag || tagsOf(r).includes(ui.tag))
      .filter((r) => !ui.source || r.source === ui.source)
      .filter((r) => !ui.niche || r.niche === ui.niche)
      .filter((r) => { if (maxAge == null) return true; const a = ageDays(r); return a != null && a <= maxAge; });
  }

  function sortList(list) {
    const rows = list.map((r) => ({ r, c: calc(r) }));
    const desc = (get) => (a, b) => {
      const x = get(a), y = get(b);
      if (x == null && y == null) return (b.r.addedAt || 0) - (a.r.addedAt || 0);
      if (x == null) return 1;
      if (y == null) return -1;
      return y - x;
    };
    const by = {
      score: desc((x) => scoreOf(x.r, x.c)),
      outlier: desc((x) => x.c.outlier),
      newest: desc((x) => (x.r.postDate ? Date.parse(x.r.postDate) : null)),
      added: desc((x) => x.r.addedAt || 0),
    };
    return rows.sort(by[ui.sort] || by.score);
  }

  function card({ r, c }) {
    const esc = H.esc;
    const img = thumbFor(r);
    const sc = scoreOf(r, c);
    const scoreLbl = r.type === 'long' ? (SCORE_BY.find((s) => s[0] === ui.scoreBy) || SCORE_BY[0])[1] + ' score' : 'Score';
    const tags = tagsOf(r);
    return `<div class="ref-card ${r.type === 'long' ? 'long' : 'short'}" data-raction="edit" data-rid="${esc(r.id)}">
      <div class="ref-thumb">${img ? `<img src="${esc(img)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<span class="ref-age">${fmtAge(c.age)}</span></div>
      <div class="ref-body">
        <div class="ref-title">${esc(label(r))}</div>
        <div class="ref-meta">${esc(r.channel || 'Unknown channel')}${r.source ? ' · ' + esc(r.source) : ''}${r.niche ? ' · ' + esc(r.niche) : ''}${r.ideaId && Store.get(r.ideaId) ? ' · 🔗' : ''}</div>
        ${tags.length ? `<div class="ref-tags">${tags.slice(0, 4).map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
      </div>
      <div class="ref-nums">
        <span class="ref-x ${c.outlier != null && c.outlier >= 5 ? 'hot' : ''}" title="Outlier: views ÷ channel typical views">${fmtX(c.outlier)}</span>
        <span class="ref-score ${sc == null ? 'blank' : ''}" title="${sc == null ? 'Rate it to get a score' : ''}">${fmtScore(sc)}</span>
        <small>${scoreLbl}</small>
      </div>
    </div>`;
  }

  function view() {
    const esc = H.esc;
    const all = Store.allResearch();
    const n = (t) => all.filter((r) => (r.type || 'short') === t).length;
    const rows = sortList(filtered());
    const tagOptions = [...new Set(all.filter((r) => (r.type || 'short') === ui.type).flatMap(tagsOf))].sort((a, b) => a.localeCompare(b));
    if (ui.tag && !tagOptions.includes(ui.tag)) ui.tag = '';
    const sel = (key, opts, allLabel) => `<select data-rfilter="${key}"><option value="">${allLabel}</option>${opts.map((o) => `<option value="${esc(o)}" ${ui[key] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    const hl = halfLives();
    const filtersOn = ui.tag || ui.source || ui.niche || ui.age !== 'all';

    return `
    <div class="page-head"><div><h1 class="page-title">Research</h1><p>Reference videos from other creators, scored by how much they beat their channel, how fresh they are and how you rated them.</p></div>
      <div class="btn-row"><button class="btn" data-raction="csv" title="Download all research as CSV">⬇ CSV</button><button class="btn primary" data-raction="new">+ Add reference</button></div></div>

    <div class="chips" style="margin-bottom:14px">
      <button class="chip ${ui.type === 'short' ? 'active' : ''}" data-raction="type" data-v="short">Shorts · ${n('short')}</button>
      <button class="chip ${ui.type === 'long' ? 'active' : ''}" data-raction="type" data-v="long">Long-form · ${n('long')}</button>
    </div>

    <div class="ref-toolbar">
      <label>Sort <select data-rfilter="sort">
        ${[['score', 'Score'], ['outlier', 'Outlier multiplier'], ['newest', 'Newest'], ['added', 'Date added']].map(([v, l]) => `<option value="${v}" ${ui.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select></label>
      ${ui.type === 'long' && ui.sort === 'score' ? `<label>Score by <select data-rfilter="scoreBy">${SCORE_BY.map(([v, l]) => `<option value="${v}" ${ui.scoreBy === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
      ${sel('tag', tagOptions, 'All tags')}
      ${sel('source', SOURCES, 'All sources')}
      ${sel('niche', NICHES, 'Core + adjacent')}
      <select data-rfilter="age">${[['all', 'Any age'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['180', 'Last 180 days']].map(([v, l]) => `<option value="${v}" ${ui.age === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      ${filtersOn ? `<button class="btn sm ghost" data-raction="clearFilters">Clear filters</button>` : ''}
    </div>

    ${rows.length ? `<div class="ref-list ${ui.type}">${rows.map(card).join('')}</div>`
      : `<div class="empty"><strong>${n(ui.type) ? 'Nothing matches these filters' : `No ${ui.type === 'long' ? 'long-form' : 'Shorts'} references yet`}</strong>${n(ui.type) ? '' : 'Tap “+ Add reference” and paste a YouTube URL.'}</div>`}

    <p class="muted ref-foot">Score = log₂(views ÷ channel typical views, floored at 0) × freshness (halves every ${hl[ui.type]} days) × ${ui.type === 'long' ? 'the chosen rating' : '(hook + fit rating)'}. Blank until rated. Half-lives are in ⚙ Settings.</p>`;
  }

  // ── Linked references on an idea ────────────────────────────────────────
  function refsFor(ideaId) { return Store.allResearch().filter((r) => r.ideaId === ideaId); }
  function refsCard(ideaId) {
    const refs = refsFor(ideaId);
    if (!refs.length) return '';
    const esc = H.esc;
    return `<div class="card">
      <div class="card-head"><h3 style="margin:0">Research references · ${refs.length}</h3><button class="btn sm ghost" data-action="goto" data-v="research">Research →</button></div>
      <div class="row-list">${refs.map((r) => { const c = calc(r); return `<div class="row clickable" data-raction="edit" data-rid="${esc(r.id)}">
        <div class="grow"><div class="title">${esc(label(r))}</div><div class="sub">${r.type === 'long' ? 'Long-form' : 'Short'} · ${esc(r.channel || 'Unknown channel')} · ${fmtAge(c.age)}</div></div>
        <span class="ref-x">${fmtX(c.outlier)}</span></div>`; }).join('')}</div>
    </div>`;
  }

  // ── Add / edit panel ────────────────────────────────────────────────────
  let panel, form, draft, editing = null, added = 0;
  const NUMS = ['subs', 'typical', 'views'];
  const TEXT = ['url', 'channel', 'postDate', 'source', 'niche', 'notes', 'ideaId', 'hook', 'firstVisual', 'topic', 'title', 'structure'];

  function readForm() {
    if (!form) return;
    TEXT.concat(NUMS).forEach((k) => { const el = form.elements[k]; if (el) draft[k] = el.value; });
    // Text left in a tag box counts as a tag.
    form.querySelectorAll('[data-tagfield] input[type=text]').forEach((inp) => {
      if (inp.value.trim()) addTag(inp.closest('[data-tagfield]').dataset.tagfield, inp.value, true);
    });
  }

  function addTag(field, text, silent) {
    const t = text.replace(/,/g, ' ').trim();
    if (!t) return;
    draft[field] = draft[field] || [];
    if (!draft[field].some((x) => x.toLowerCase() === t.toLowerCase())) draft[field].push(t);
    if (!silent) renderTagField(field);
  }

  function tagField(field) {
    const esc = H.esc;
    return `<div class="tag-field" data-tagfield="${field}">
      <div class="tag-box">${(draft[field] || []).map((t) => `<span class="tag-chip">${esc(t)}<button type="button" data-tagdel="${esc(t)}" aria-label="Remove">×</button></span>`).join('')}
        <input type="text" list="dl-${field}" placeholder="${(draft[field] || []).length ? 'Add another' : esc(TAG_HINTS[field])}" autocomplete="off"></div>
      <datalist id="dl-${field}">${allTags(field).map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
    </div>`;
  }
  function renderTagField(field) {
    const box = form.querySelector(`[data-tagfield="${field}"]`);
    if (!box) return;
    box.outerHTML = tagField(field);
    form.querySelector(`[data-tagfield="${field}"] input`).focus();
  }

  function ratingField(k, lbl) {
    const v = rating(draft[k]);
    return `<div class="stat-field"><span>${lbl}</span><div class="rating" data-rating="${k}">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-rate="${n}" class="${v != null && n <= v ? 'on' : ''}">${n}</button>`).join('')}</div></div>`;
  }

  function previewHTML(live) {
    const esc = H.esc;
    // live: read the URL box as typed; otherwise the form is being (re)built from the draft.
    const url = live && form.elements.url ? form.elements.url.value : draft.url;
    const img = thumbFor({ type: draft.type, url, thumbImg: draft.thumbImg });
    return img ? `<img src="${esc(img)}" alt="" onerror="this.remove()">` : '<span>Thumbnail appears when you paste a YouTube link</span>';
  }

  function formHTML() {
    const esc = H.esc;
    const d = draft;
    const t = d.type === 'long' ? 'long' : 'short';
    const inp = (k, lbl, attrs) => `<label class="stat-field"><span>${lbl}</span><input name="${k}" value="${esc(d[k] == null ? '' : d[k])}" ${attrs || 'type="text"'}></label>`;
    const ideas = Store.all().slice().sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    return `
      <div class="sheet-grab"></div>
      <div class="sheet-head"><h2>${editing ? 'Edit reference' : 'New reference'}</h2><button type="button" class="btn ghost sm" data-rclose>Done</button></div>
      <div class="chips"><button type="button" class="chip ${t === 'short' ? 'active' : ''}" data-rtype="short">Short</button><button type="button" class="chip ${t === 'long' ? 'active' : ''}" data-rtype="long">Long-form</button></div>

      <label class="stat-field"><span>YouTube URL *</span><input name="url" type="text" inputmode="url" value="${esc(d.url || '')}" placeholder="Paste the link first" autocomplete="off"></label>
      <div class="rf-preview ${t}">${previewHTML()}</div>

      <div class="rf-grid">
        ${inp('views', 'Video views *', 'type="number" inputmode="numeric" min="0"')}
        ${inp('typical', 'Channel typical views', 'type="number" inputmode="numeric" min="0" placeholder="Median of recent ' + (t === 'long' ? 'videos' : 'Shorts') + '"')}
        ${inp('channel', 'Channel name')}
        ${inp('subs', 'Channel subscribers', 'type="number" inputmode="numeric" min="0"')}
        ${inp('postDate', 'Post date', 'type="date"')}
        <label class="stat-field"><span>Source</span><select name="source"><option value="">—</option>${SOURCES.map((s) => `<option ${d.source === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <label class="stat-field"><span>Niche</span><select name="niche"><option value="">—</option>${NICHES.map((s) => `<option ${d.niche === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      </div>

      ${t === 'short' ? `
        ${inp('hook', 'Hook text', 'type="text" placeholder="First spoken or on-screen line"')}
        ${inp('firstVisual', 'First visual', 'type="text" placeholder="What’s on screen in the first second"')}
        ${inp('topic', 'Idea / topic', 'type="text" placeholder="One line"')}
        <div class="stat-field"><span>${TAG_LABELS.hookTypes}</span>${tagField('hookTypes')}</div>
      ` : `
        ${inp('title', 'Title')}
        <div class="stat-field"><span>${TAG_LABELS.titlePatterns}</span>${tagField('titlePatterns')}</div>
        <div class="stat-field"><span>Thumbnail image</span><div class="btn-row">
          <span class="btn sm file-btn">${d.thumbImg ? 'Replace image' : 'Upload / screenshot'}<input type="file" accept="image/*" data-rthumb></span>
          ${d.thumbImg ? '<button type="button" class="btn sm ghost" data-rthumbclear>Use YouTube thumbnail</button>' : ''}</div></div>
        <div class="stat-field"><span>${TAG_LABELS.thumbStyles}</span>${tagField('thumbStyles')}</div>
        <label class="stat-field"><span>Structure outline</span><textarea name="structure" rows="4" placeholder="0:00 hook → 0:40 setup → beats → payoff">${esc(d.structure || '')}</textarea></label>
      `}

      <div class="rf-ratings">${RATINGS[t].map(([k, l]) => ratingField(k, l)).join('')}</div>

      <label class="stat-field"><span>Notes</span><textarea name="notes" rows="2">${esc(d.notes || '')}</textarea></label>
      <label class="stat-field"><span>Linked idea</span><select name="ideaId"><option value="">— none —</option>${ideas.map((i) => `<option value="${esc(i.id)}" ${d.ideaId === i.id ? 'selected' : ''}>${esc(i.title || 'Untitled idea')}</option>`).join('')}</select></label>

      <div class="btn-row rf-actions">
        <button class="btn primary" type="submit">${editing ? 'Save' : 'Save & add another'}</button>
        ${editing ? '<button type="button" class="btn ghost danger" data-rdelete style="margin-left:auto">Delete</button>' : ''}
      </div>
      <p class="muted sheet-count" data-rcount>${editing ? '' : added ? `${added} saved — keep going.` : 'Stays open so you can add several in a row.'}</p>`;
  }

  function renderForm() {
    form.innerHTML = formHTML();
  }

  function openPanel(entry) {
    editing = entry ? entry.id : null;
    draft = entry ? JSON.parse(JSON.stringify(entry)) : { type: ui.type };
    if (!entry) added = 0;
    renderForm();
    panel.classList.remove('hidden');
    document.body.classList.add('rpanel-open');
    requestAnimationFrame(() => panel.classList.add('open'));
    form.scrollTop = 0;
    if (!entry) form.elements.url.focus();
  }
  function closePanel() {
    panel.classList.remove('open');
    document.body.classList.remove('rpanel-open');
    setTimeout(() => panel.classList.add('hidden'), 200);
  }

  function save() {
    readForm();
    const url = (draft.url || '').trim();
    if (!url) { H.toast('Paste the video URL first'); form.elements.url.focus(); return; }
    if (num(draft.views) == null) { H.toast('Add the video views'); form.elements.views.focus(); return; }
    const now = Date.now();
    const base = editing ? Store.getResearch(editing) || {} : { id: 'r_' + Store.uid(), addedAt: now, createdAt: now };
    const r = Object.assign({}, base, draft, { url });
    NUMS.forEach((k) => { r[k] = num(r[k]) == null ? '' : num(r[k]); });
    r.type = draft.type === 'long' ? 'long' : 'short';
    Store.saveResearch(r);
    if (editing) {
      H.toast('Saved');
      closePanel();
    } else {
      added++;
      H.toast('Reference saved 🔎');
      // Keep type, source and niche — they're usually the same for a batch.
      draft = { type: r.type, source: r.source, niche: r.niche };
      renderForm();
      form.scrollTop = 0;
      form.elements.url.focus();
    }
    ui.type = r.type;
    saveUI();
    H.render();
  }

  // ── CSV export ──────────────────────────────────────────────────────────
  function csv() {
    const cols = ['type', 'url', 'title', 'hook', 'topic', 'firstVisual', 'channel', 'subs', 'typical', 'views', 'postDate', 'source', 'niche',
      'hookTypes', 'titlePatterns', 'thumbStyles', 'hookRating', 'fitRating', 'titleRating', 'thumbRating', 'structureRating', 'structure', 'notes', 'linkedIdea', 'dateAdded',
      'outlier', 'freshness', 'shortScore', 'titleScore', 'thumbScore', 'structureScore'];
    const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const r4 = (x) => (x == null ? '' : Math.round(x * 1000) / 1000);
    const lines = [cols.join(',')];
    Store.allResearch().sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0)).forEach((r) => {
      const c = calc(r);
      const idea = r.ideaId && Store.get(r.ideaId);
      const row = Object.assign({}, r, {
        type: r.type || 'short', hookTypes: (r.hookTypes || []).join('; '), titlePatterns: (r.titlePatterns || []).join('; '), thumbStyles: (r.thumbStyles || []).join('; '),
        linkedIdea: idea ? idea.title : '', dateAdded: r.addedAt ? new Date(r.addedAt).toISOString().slice(0, 10) : '',
        outlier: r4(c.outlier), freshness: r4(c.F), shortScore: r.type === 'long' ? '' : r4(c.score),
        titleScore: r.type === 'long' ? r4(c.title) : '', thumbScore: r.type === 'long' ? r4(c.thumb) : '', structureScore: r.type === 'long' ? r4(c.structure) : '',
      });
      lines.push(cols.map((k) => cell(row[k])).join(','));
    });
    H.download(`scriptforge-research-${new Date().toISOString().slice(0, 10)}.csv`, '﻿' + lines.join('\r\n'), 'text/csv');
  }

  // ── Events ──────────────────────────────────────────────────────────────
  function onMainClick(e) {
    const el = e.target.closest('[data-raction]');
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    const a = el.dataset.raction;
    if (a === 'new') openPanel(null);
    else if (a === 'edit') { const r = Store.getResearch(el.dataset.rid); if (r) openPanel(r); }
    else if (a === 'type') { ui.type = el.dataset.v; saveUI(); H.render(); }
    else if (a === 'csv') csv();
    else if (a === 'clearFilters') { ui.tag = ''; ui.source = ''; ui.niche = ''; ui.age = 'all'; saveUI(); H.render(); }
  }
  function onMainChange(e) {
    const el = e.target;
    if (!el.dataset || !el.dataset.rfilter) return;
    ui[el.dataset.rfilter] = el.value;
    saveUI();
    H.render();
  }

  function onFormClick(e) {
    const t = e.target;
    if (t.closest('[data-rclose]')) { closePanel(); return; }
    const typeBtn = t.closest('[data-rtype]');
    if (typeBtn) { readForm(); draft.type = typeBtn.dataset.rtype; renderForm(); return; }
    const rate = t.closest('[data-rate]');
    if (rate) {
      const k = rate.closest('[data-rating]').dataset.rating;
      const n = +rate.dataset.rate;
      draft[k] = rating(draft[k]) === n ? '' : n; // tap the same number again to clear
      rate.closest('[data-rating]').querySelectorAll('button').forEach((b) => b.classList.toggle('on', draft[k] !== '' && +b.dataset.rate <= n));
      return;
    }
    const del = t.closest('[data-tagdel]');
    if (del) {
      readForm();
      const field = del.closest('[data-tagfield]').dataset.tagfield;
      draft[field] = (draft[field] || []).filter((x) => x !== del.dataset.tagdel);
      renderTagField(field);
      return;
    }
    if (t.closest('[data-rthumbclear]')) { readForm(); draft.thumbImg = ''; renderForm(); return; }
    if (t.closest('[data-rdelete]')) {
      if (!confirm('Delete this reference?')) return;
      Store.removeResearch(editing);
      H.toast('Deleted');
      closePanel();
      H.render();
    }
  }
  function onFormKey(e) {
    const tf = e.target.closest && e.target.closest('[data-tagfield]');
    if (tf && (e.key === 'Enter' || e.key === ',')) {
      e.preventDefault();
      readFormExceptTags();
      addTag(tf.dataset.tagfield, e.target.value);
      return;
    }
    if (tf && e.key === 'Backspace' && !e.target.value) {
      const f = tf.dataset.tagfield;
      if ((draft[f] || []).length) { readFormExceptTags(); draft[f].pop(); renderTagField(f); }
    }
  }
  function readFormExceptTags() {
    TEXT.concat(NUMS).forEach((k) => { const el = form.elements[k]; if (el) draft[k] = el.value; });
  }
  function onFormInput(e) {
    if (e.target.name === 'url') form.querySelector('.rf-preview').innerHTML = previewHTML(true);
    // Picking a suggestion from the datalist adds it straight away.
    const tf = e.target.closest && e.target.closest('[data-tagfield]');
    if (tf && e.inputType === 'insertReplacementText') { readFormExceptTags(); addTag(tf.dataset.tagfield, e.target.value); }
  }
  function onFormChange(e) {
    if (!e.target.hasAttribute('data-rthumb') || !e.target.files[0]) return;
    readForm();
    H.resizeImage(e.target.files[0], 640).then((data) => { draft.thumbImg = data; renderForm(); })
      .catch(() => H.toast('Could not read that image'));
  }

  function init(helpers) {
    H = helpers;
    panel = document.getElementById('rpanel');
    form = document.getElementById('rform');
    const main = document.getElementById('main');
    main.addEventListener('click', onMainClick, true);
    main.addEventListener('change', onMainChange);
    form.addEventListener('click', onFormClick);
    form.addEventListener('keydown', onFormKey);
    form.addEventListener('input', onFormInput);
    form.addEventListener('change', onFormChange);
    form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
    panel.querySelector('.rpanel-backdrop').addEventListener('click', closePanel);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && panel && !panel.classList.contains('hidden') && !document.body.classList.contains('presenting')) closePanel();
    });
  }

  window.Research = { init, view, refsCard, refsFor, openNew: () => openPanel(null), calc, halfLives };
})();
