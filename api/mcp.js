// ─── ScriptForge connector for Claude (MCP) ─────────────────────────────────
// A Vercel serverless function that lets Claude read your ideas, scripts,
// research and stats, edit skeletons and research, and log past videos.
// It talks to the same Firestore database the app uses, over its REST API,
// so changes show up in the open app live. No dependencies.
//
// Setup: in Vercel → Project → Settings → Environment Variables, add
// SF_MCP_KEY (any long random string), then redeploy. Add this URL as a
// custom connector in Claude:  https://<your-site>/api/mcp?key=<SF_MCP_KEY>

const PROJECT_ID = process.env.SF_FIREBASE_PROJECT || 'scriptforge-ff54b';
const API_KEY = process.env.SF_FIREBASE_API_KEY || 'AIzaSyCr0YYazRYgReRxNfWPhr8HZkpl0EImbYc';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

// Mirrors Store.DEFAULT_CHECKLIST: the app ignores a settings doc without a checklist.
const DEFAULT_CHECKLIST = [
  { id: 'click', text: 'I would click this if a stranger made it' },
  { id: 'pitch', text: 'I can pitch it in one sentence' },
  { id: 'package', text: 'I can already picture the title + thumbnail' },
  { id: 'curiosity', text: 'There is a clear curiosity gap — a question the viewer needs answered' },
  { id: 'stakes', text: 'There are real stakes — something to win or lose' },
  { id: 'broad', text: 'It can reach beyond my current audience' },
  { id: 'angle', text: 'I have an angle nobody else has done' },
  { id: 'excited', text: "I'd be excited to spend 20+ hours on it" },
  { id: 'feasible', text: 'I can actually make it (time, money, access)' },
  { id: 'payoff', text: 'The ending can pay off the promise' },
];

// ── Firestore REST ──────────────────────────────────────────────────────────
function toValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  return { mapValue: { fields: toFields(v) } };
}
function toFields(obj) {
  const f = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) f[k] = toValue(v);
  return f;
}
function fromValue(v) {
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) return fromFields(v.mapValue.fields || {});
  return null;
}
function fromFields(f) {
  const o = {};
  for (const [k, v] of Object.entries(f || {})) o[k] = fromValue(v);
  return o;
}

async function fs(path, opts = {}) {
  const sep = path.includes('?') ? '&' : '?';
  const r = await fetch(`${BASE}/${path}${sep}key=${API_KEY}`, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (r.status === 404 && opts.allow404) return null;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Firestore ${r.status}: ${(data.error && data.error.message) || r.statusText}`);
  return data;
}
async function getDoc(path) {
  const d = await fs(path, { allow404: true });
  return d ? fromFields(d.fields) : null;
}
async function setDoc(path, obj) {
  await fs(path, { method: 'PATCH', body: { fields: toFields(JSON.parse(JSON.stringify(obj))) } });
}
async function allDocs() {
  const out = [];
  let token = '';
  do {
    const d = await fs(`ideas?pageSize=300${token ? '&pageToken=' + encodeURIComponent(token) : ''}`);
    (d.documents || []).forEach((doc) => out.push(fromFields(doc.fields)));
    token = d.nextPageToken || '';
  } while (token);
  return out;
}

// ── Helpers (mirror js/store.js) ───────────────────────────────────────────
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

// Uploaded images are stored as base64 data URIs; leave them out of what Claude reads.
function stripImages(o) {
  if (typeof o === 'string') return o.startsWith('data:image/') ? '[image]' : o;
  if (Array.isArray(o)) return o.map(stripImages);
  if (o && typeof o === 'object') {
    const r = {};
    for (const [k, v] of Object.entries(o)) r[k] = stripImages(v);
    return r;
  }
  return o;
}

function blankIdea(title) {
  const now = Date.now();
  return {
    id: uid(), title: title || '', notes: '', tags: [], status: 'new', starred: false, onDeck: false,
    createdAt: now, updatedAt: now, vet: { checks: {}, notes: '' },
    skeleton: { title: '', thumbText: '', thumbDesc: '', thumbBg: '#1f1f1a', thumbColor: '#ffffff', thumbImg: '', hook: '', stakes: '', outline: '', payoff: '', audience: '', notes: '' },
    prod: null,
  };
}
function blankProd(idea) {
  const s = idea.skeleton || {};
  const beats = (s.outline || '').split('\n')
    .map((l) => l.replace(/^\s*([-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean)
    .map((text, i) => ({ id: uid(), text, link: i === 0 ? '' : /^but\b/i.test(text) ? 'but' : /^and\b/i.test(text) ? 'and' : 'therefore' }));
  return {
    titles: s.title ? [{ id: uid(), text: s.title, pick: true }] : [],
    thumbs: [], beats, hook: s.hook || '', stakes: s.stakes || '', promise: '', openLoops: '',
    resolution: s.payoff || '', cta: '', script: '', wpm: 150, checklist: {}, publishDate: '', publishedUrl: '',
    tasks: [], projectNotes: '', shorts: [],
  };
}

const SKELETON_FIELDS = ['title', 'thumbText', 'thumbDesc', 'thumbBg', 'thumbColor', 'hook', 'stakes', 'outline', 'payoff', 'audience', 'notes'];
const RESEARCH_TEXT = ['url', 'channel', 'postDate', 'source', 'niche', 'hook', 'firstVisual', 'topic', 'title', 'structure', 'notes', 'ideaId'];
const RESEARCH_NUMS = ['views', 'typical', 'subs'];
const RESEARCH_TAGS = ['hookTypes', 'titlePatterns', 'thumbStyles'];
const RESEARCH_RATINGS = ['hookRating', 'fitRating', 'titleRating', 'thumbRating', 'structureRating'];
const LONG_METRICS = ['views', 'length', 'impressions', 'ctr', 'avgPct', 'avgDur', 'watchHours', 'likes', 'comments', 'subs'];
const LONG_TEXT = ['title', 'hook', 'stakes', 'promise', 'openLoops', 'resolution', 'cta', 'script', 'projectNotes', 'notes'];
const SHORT_TEXT = ['title', 'hook', 'visual', 'audio', 'script'];
const SHORT_METRICS =['views', 'length', 'stayed', 'avgPct', 'avgDur', 'likes', 'comments', 'shares', 'subs'];

function pick(src, keys) {
  const o = {};
  keys.forEach((k) => { if (src[k] !== undefined) o[k] = src[k]; });
  return o;
}
const str = { type: 'string' };
const numOrStr = { type: ['number', 'string'] };
const props = (keys, schema) => Object.fromEntries(keys.map((k) => [k, schema]));

// ── Tools ───────────────────────────────────────────────────────────────────
const TOOLS = [
  {
    name: 'list_ideas',
    description: 'List every video idea in ScriptForge with its id, title, status (new | parked | rejected | approved | production | published), tags, starred and on-deck flags. Use get_idea for an idea\'s full skeleton, script, analytics and transcript.',
    inputSchema: { type: 'object', properties: { status: { type: 'string', description: 'Only ideas with this status.' } } },
    async run({ status }) {
      const docs = (await allDocs()).filter((d) => d.kind !== 'research' && (!status || d.status === status));
      docs.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      return docs.map((d) => ({ id: d.id, title: d.title, status: d.status, tags: d.tags, starred: d.starred, onDeck: d.onDeck, past: d.past || undefined, skeletonTitle: (d.skeleton && d.skeleton.title) || undefined }));
    },
  },
  {
    name: 'get_idea',
    description: 'Get one idea in full: notes, vetting, skeleton (title, thumbnail text, hook, stakes, outline, payoff, audience), production (titles, beats, hook, script, checklist, shorts, tasks), analytics and transcript.',
    inputSchema: { type: 'object', properties: { id: str }, required: ['id'] },
    async run({ id }) {
      const d = await getDoc(`ideas/${encodeURIComponent(id)}`);
      if (!d || d.kind === 'research') throw new Error(`No idea with id ${id}`);
      return stripImages(d);
    },
  },
  {
    name: 'list_research',
    description: 'List research references (other creators\' videos) in full. type is "short" or "long"; ideaId links a reference to an idea.',
    inputSchema: { type: 'object', properties: { type: { type: 'string', enum: ['short', 'long'] }, ideaId: str } },
    async run({ type, ideaId }) {
      return stripImages((await allDocs()).filter((d) => d.kind === 'research' && (!type || d.type === type) && (!ideaId || d.ideaId === ideaId)));
    },
  },
  {
    name: 'get_settings',
    description: 'Get app settings: the vetting checklist, profile, research half-lives, and logged past Shorts (pastShorts) with their analytics.',
    inputSchema: { type: 'object', properties: {} },
    async run() { return stripImages((await getDoc('meta/settings')) || { checklist: DEFAULT_CHECKLIST, pastShorts: [] }); },
  },
  {
    name: 'update_skeleton',
    description: 'Edit an idea\'s skeleton. Only the fields you pass change. outline is one beat per line. thumbBg/thumbColor are hex colors.',
    inputSchema: { type: 'object', properties: { id: str, ...props(SKELETON_FIELDS, str) }, required: ['id'] },
    async run(args) {
      const path = `ideas/${encodeURIComponent(args.id)}`;
      const d = await getDoc(path);
      if (!d || d.kind === 'research') throw new Error(`No idea with id ${args.id}`);
      const changes = pick(args, SKELETON_FIELDS);
      if (!Object.keys(changes).length) throw new Error('Pass at least one skeleton field to change.');
      d.skeleton = Object.assign({}, d.skeleton || blankIdea().skeleton, changes);
      d.updatedAt = Date.now();
      await setDoc(path, d);
      return { ok: true, id: d.id, skeleton: stripImages(d.skeleton) };
    },
  },
  {
    name: 'save_research',
    description: 'Add a research reference (omit id; url and views are required) or edit one (pass its id; only the fields you pass change). Shorts use hook, firstVisual, topic, hookTypes, hookRating, fitRating. Long-form uses title, titlePatterns, thumbStyles, structure, titleRating, thumbRating, structureRating. Ratings are 1–5. source: Home feed | Shorts scroll | Search | Outlier tool | Other. niche: Core | Adjacent. postDate: YYYY-MM-DD.',
    inputSchema: {
      type: 'object',
      properties: {
        id: str, type: { type: 'string', enum: ['short', 'long'] },
        ...props(RESEARCH_TEXT, str), ...props(RESEARCH_NUMS, numOrStr),
        ...props(RESEARCH_TAGS, { type: 'array', items: str }), ...props(RESEARCH_RATINGS, { type: 'number', minimum: 1, maximum: 5 }),
      },
    },
    async run(args) {
      const now = Date.now();
      let r;
      if (args.id) {
        r = await getDoc(`ideas/${encodeURIComponent(args.id)}`);
        if (!r || r.kind !== 'research') throw new Error(`No research reference with id ${args.id}`);
      } else {
        if (!args.url) throw new Error('url is required for a new reference.');
        if (args.views === undefined || args.views === '') throw new Error('views is required for a new reference.');
        r = { id: 'r_' + uid(), addedAt: now, createdAt: now, type: 'short' };
      }
      Object.assign(r, pick(args, RESEARCH_TEXT.concat(RESEARCH_TAGS, RESEARCH_RATINGS, ['type'])));
      RESEARCH_NUMS.forEach((k) => {
        if (args[k] === undefined) return;
        const n = args[k] === '' || isNaN(+args[k]) ? '' : +args[k];
        r[k] = n;
      });
      r.type = r.type === 'long' ? 'long' : 'short';
      r.kind = 'research';
      r.updatedAt = now;
      await setDoc(`ideas/${encodeURIComponent(r.id)}`, r);
      return { ok: true, created: !args.id, reference: stripImages(r) };
    },
  },
  {
    name: 'log_past_video',
    description: 'Log a video or Short made before ScriptForge so it shows in Profile and is ranked with the rest. kind "long" creates a published idea; kind "short" adds to past Shorts, or updates the logged Short with the same url (only the fields you pass change). Shorts also take hook, script, visual, audio. Optional analytics — long: views, length (e.g. "12:34"), impressions, ctr, avgPct, avgDur, watchHours, likes, comments, subs. short: views, length, stayed (viewed vs swiped %), avgPct, avgDur (e.g. "0:18"), likes, comments, shares, subs.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['long', 'short'] }, title: str,
        date: { type: 'string', description: 'Posted on, YYYY-MM-DD' }, url: str,
        hook: str, script: str, visual: str, audio: str,
        analytics: { type: 'object', properties: props(Array.from(new Set(LONG_METRICS.concat(SHORT_METRICS))), numOrStr) },
      },
      required: ['kind', 'title'],
    },
    async run({ kind, title, date, url, analytics, ...rest }) {
      const text = pick(rest, SHORT_TEXT.filter((k) => k !== 'title'));
      if (!String(title || '').trim()) throw new Error('title is required.');
      const a = pick(analytics || {}, kind === 'long' ? LONG_METRICS : SHORT_METRICS);
      if (kind === 'long') {
        const idea = blankIdea(title.trim());
        idea.status = 'published';
        idea.past = true;
        idea.publishedAt = date ? new Date(date).getTime() : Date.now();
        idea.prod = blankProd(idea);
        idea.prod.publishDate = date || '';
        idea.prod.publishedUrl = (url || '').trim();
        idea.analytics = a;
        await setDoc(`ideas/${idea.id}`, idea);
        return { ok: true, kind, id: idea.id, title: idea.title, analytics: a };
      }
      const s = (await getDoc('meta/settings')) || {};
      if (!Array.isArray(s.checklist)) s.checklist = DEFAULT_CHECKLIST.slice();
      s.pastShorts = s.pastShorts || [];
      const cleanUrl = (url || '').trim();
      const existing = cleanUrl && s.pastShorts.find((p) => (p.url || '').trim() === cleanUrl);
      if (existing) {
        existing.title = title.trim();
        if (date) existing.date = date;
        Object.assign(existing, text);
        existing.analytics = Object.assign({}, existing.analytics || {}, a);
        await setDoc('meta/settings', s);
        return { ok: true, kind, updated: true, id: existing.id, title: existing.title, analytics: existing.analytics };
      }
      const short = { id: uid(), title: title.trim(), date: date || '', url: cleanUrl, ...text, analytics: a };
      s.pastShorts.push(short);
      await setDoc('meta/settings', s);
      return { ok: true, kind, id: short.id, title: short.title, analytics: a };
    },
  },
  {
    name: 'update_posted_video',
    description: 'Edit a posted video or Short. Only the fields you pass change; analytics are merged. kind "long": id is the published idea id (list_ideas status "published"); fields title, hook, stakes, promise, openLoops, resolution, cta, script, projectNotes, notes, date, url. kind "short": id is a logged past Short id (get_settings pastShorts) or a Short id inside an idea (get_idea prod.shorts); fields title, hook, visual, audio, script, date, url. analytics uses the same keys as log_past_video, plus notes ("what worked / what didn\'t").',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['long', 'short'] }, id: str,
        ...props(LONG_TEXT.concat(SHORT_TEXT, ['date', 'url']).filter((k, i, a) => a.indexOf(k) === i), str),
        analytics: { type: 'object', properties: { ...props(Array.from(new Set(LONG_METRICS.concat(SHORT_METRICS))), numOrStr), notes: str } },
      },
      required: ['kind', 'id'],
    },
    async run(args) {
      const { kind, id } = args;
      const metrics = (kind === 'long' ? LONG_METRICS : SHORT_METRICS).concat('notes');
      const a = pick(args.analytics || {}, metrics);
      if (kind === 'long') {
        const path = `ideas/${encodeURIComponent(id)}`;
        const d = await getDoc(path);
        if (!d || d.kind === 'research' || d.status !== 'published') throw new Error(`No published video with id ${id}`);
        d.prod = d.prod || blankProd(d);
        const f = pick(args, LONG_TEXT);
        if (f.title !== undefined) {
          d.title = f.title;
          const titles = d.prod.titles = d.prod.titles || [];
          const picked = titles.find((x) => x.pick);
          if (picked) picked.text = f.title; else titles.unshift({ id: uid(), text: f.title, pick: true });
          delete f.title;
        }
        if (f.notes !== undefined) { d.notes = f.notes; delete f.notes; }
        Object.assign(d.prod, f);
        if (args.date !== undefined) { d.prod.publishDate = args.date; if (args.date) d.publishedAt = new Date(args.date).getTime(); }
        if (args.url !== undefined) d.prod.publishedUrl = args.url.trim();
        d.analytics = Object.assign({}, d.analytics || {}, a);
        d.updatedAt = Date.now();
        await setDoc(path, d);
        return { ok: true, kind, id, title: d.title, prod: stripImages(pick(d.prod, LONG_TEXT.concat(['publishDate', 'publishedUrl']))), analytics: d.analytics };
      }
      const f = pick(args, SHORT_TEXT);
      const s = (await getDoc('meta/settings')) || {};
      const past = (s.pastShorts || []).find((p) => p.id === id);
      if (past) {
        Object.assign(past, f);
        if (args.date !== undefined) past.date = args.date;
        if (args.url !== undefined) past.url = args.url.trim();
        past.analytics = Object.assign({}, past.analytics || {}, a);
        await setDoc('meta/settings', s);
        return { ok: true, kind, id, short: stripImages(past) };
      }
      const owner = (await allDocs()).find((d) => d.kind !== 'research' && d.prod && (d.prod.shorts || []).some((x) => x.id === id));
      if (!owner) throw new Error(`No posted Short with id ${id}`);
      const sh = owner.prod.shorts.find((x) => x.id === id);
      Object.assign(sh, f);
      if (args.date !== undefined) sh.postedDate = args.date;
      if (args.url !== undefined) sh.url = args.url.trim();
      sh.analytics = Object.assign({}, sh.analytics || {}, a);
      owner.updatedAt = Date.now();
      await setDoc(`ideas/${encodeURIComponent(owner.id)}`, owner);
      return { ok: true, kind, id, ideaId: owner.id, short: stripImages(sh) };
    },
  },
  {
    name: 'delete_past_short',
    description: 'Remove one logged past Short from Profile by its id (from get_settings pastShorts).',
    inputSchema: { type: 'object', properties: { id: str }, required: ['id'] },
    async run({ id }) {
      const s = (await getDoc('meta/settings')) || {};
      const list = s.pastShorts || [];
      const k = list.findIndex((p) => p.id === id);
      if (k < 0) throw new Error(`No past Short with id ${id}`);
      const [removed] = list.splice(k, 1);
      await setDoc('meta/settings', s);
      return { ok: true, removed: { id: removed.id, title: removed.title } };
    },
  },
];

// ── MCP over HTTP (stateless JSON-RPC) ─────────────────────────────────────
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

async function handle(msg) {
  const { id, method, params = {} } = msg;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  if (id === undefined) return null; // notification
  if (method === 'initialize') {
    return ok({
      protocolVersion: PROTOCOLS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'scriptforge', version: '1.0.0' },
      instructions: 'ScriptForge is Bradley\'s YouTube idea-to-video pipeline. Ideas move new → approved (skeleton) → production (script) → published. Research references are other creators\' videos.',
    });
  }
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool ${params.name}` } };
    try {
      const out = await tool.run(params.arguments || {});
      return ok({ content: [{ type: 'text', text: JSON.stringify(out, null, 1) }] });
    } catch (e) {
      return ok({ content: [{ type: 'text', text: String(e.message || e) }], isError: true });
    }
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
}

module.exports = async (req, res) => {
  const secret = process.env.SF_MCP_KEY;
  if (!secret) return res.status(503).json({ error: 'SF_MCP_KEY is not set in Vercel.' });
  const auth = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if ((req.query && req.query.key) !== secret && auth !== secret) return res.status(401).json({ error: 'Unauthorized' });
  if (req.method !== 'POST') return res.status(405).setHeader('Allow', 'POST').end();

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
  if (!body) return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });

  const batch = Array.isArray(body);
  const replies = (await Promise.all((batch ? body : [body]).map(handle))).filter(Boolean);
  if (!replies.length) return res.status(202).end();
  res.setHeader('Content-Type', 'application/json');
  return res.status(200).send(JSON.stringify(batch ? replies : replies[0]));
};

module.exports._test = { toValue, fromValue, toFields, fromFields, TOOLS, handle };
