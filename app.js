'use strict';
const $ = s => document.querySelector(s), main = $('#main'), q = $('#q');
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const APP_VERSION = 3;  // keep in step with VERSION in sw.js
const DAY = 864e5, WEEK_SIZE = 5;

/* ---------- saved data (stays on this phone) ---------- */
const KEY = 'enlighten';
const blank = () => ({ v: 1, log: [], weeks: {}, online: {}, books: [], book: null, more: {} });
let db;
try { db = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY))); } catch { db = blank(); }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { toast('Could not save: storage is full'); } };

/* ---------- dates ---------- */
const day0 = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const monday = d => { d = day0(d); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; };
const p2 = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const fmt = (d, o) => d.toLocaleDateString('en-GB', o);
const weekNo = d => {
  const t = monday(d); t.setDate(t.getDate() + 3);
  const j = new Date(t.getFullYear(), 0, 4);
  return 1 + Math.round((monday(t) - monday(j)) / (7 * DAY));
};

/* ---------- dictionary ---------- */
const shards = {};
const norm = s => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim().replace(/^[^\p{L}]+|[^\p{L}.']+$/gu, '');
const fileOf = w => { const c = w[1]; return DICT.map[w[0] + (c >= 'a' && c <= 'z' ? c : 'a')]; };
function shard(w) {
  const f = fileOf(w);
  if (f === undefined) return Promise.resolve({});
  return shards[f] ||= fetch(`dict/${String(f).padStart(3, '0')}.json`)
    .then(r => { if (!r.ok) throw Error(r.status); return r.json(); })
    .catch(e => { delete shards[f]; throw e; });
}
const IRR = {};
('arose arise,arisen arise,ate eat,awoke awake,bade bid,beheld behold,bent bend,besought beseech,bore bear,borne bear,bought buy,bound bind,' +
 'broke break,brought bring,built build,came come,caught catch,chose choose,clad clothe,clove cleave,crept creep,dealt deal,drew draw,drove drive,' +
 'fed feed,fell fall,fled flee,flung fling,forbade forbid,forsook forsake,fought fight,froze freeze,gave give,grew grow,held hold,kept keep,' +
 'knelt kneel,knew know,laid lay,leapt leap,led lead,lost lose,made make,meant mean,men man,mice mouse,paid pay,ran run,rode ride,rose rise,' +
 'said say,sang sing,sank sink,saw see,shook shake,shone shine,shrank shrink,slew slay,slain slay,slept sleep,slid slide,slung sling,smote smite,' +
 'sought seek,spoke speak,sprang spring,stole steal,stood stand,strode stride,strove strive,struck strike,stung sting,swam swim,swept sweep,' +
 'swore swear,swung swing,taught teach,thought think,threw throw,told tell,took take,tore tear,trod tread,went go,wept weep,women woman,' +
 'wore wear,wove weave,wrote write,wrought work,children child,geese goose,teeth tooth,feet foot,oxen ox,lice louse,brethren brother').split(',').forEach(p => { const [a, b] = p.split(' '); IRR[a] = b; });

// Possible base forms, so "perfidies" finds "perfidy".
function bases(w) {
  const o = [];
  if (has(IRR, w)) o.push(IRR[w]);
  const r = (e, t) => { if (w.endsWith(e) && w.length - e.length > 1) o.push(w.slice(0, -e.length) + t); };
  r("'s", ''); r('ies', 'y'); r('ves', 'f'); r('ves', 'fe'); r('es', ''); r('s', ''); r('men', 'man');
  const m = w.match(/^(.+)([b-df-hj-np-tv-z])\2(ed|ing|er|est)$/);
  if (m) o.push(m[1] + m[2]);
  r('ied', 'y'); r('ed', 'e'); r('ed', ''); r('ing', 'e'); r('ing', '');
  r('ier', 'y'); r('iest', 'y'); r('er', 'e'); r('er', ''); r('est', 'e'); r('est', '');
  r('ily', 'y'); r('ly', ''); r('iness', 'y'); r('ness', '');
  return o;
}
async function local(w) {
  if (!w) return null;
  const s = await shard(w);
  if (has(s, w)) return { key: w, name: s[w][0], pos: s[w][1], say: s[w][2] };
  if (has(db.online, w)) return { key: w, name: w, pos: db.online[w].pos, web: db.online[w].src };
  for (const b of [w.replace(/[- ]/g, ''), w.replace(/-/g, ' '), w.replace(/ /g, '-'), ...bases(w)]) {
    if (b === w || !b) continue;
    const t = await shard(b);
    if (has(t, b)) return { key: b, name: t[b][0], pos: t[b][1], say: t[b][2] };
  }
  return null;
}

// Only words missing from the built-in dictionary are ever sent online.
const get = url => fetch(url, { signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined });
async function online(w) {
  let reached = false;
  try {
    const r = await get('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(w));
    if (r.ok) {
      const pos = [];
      for (const e of await r.json()) for (const m of e.meanings || []) {
        let g = pos.find(p => p[0] === m.partOfSpeech);
        if (!g) pos.push(g = [m.partOfSpeech, []]);
        m.definitions.forEach((d, i) => g[1].push([d.definition, d.example ? [d.example] : [],
          [...new Set([...(d.synonyms || []), ...(i ? [] : m.synonyms || [])])].slice(0, 8)]));
      }
      if (pos.length) return keep(w, pos);
    }
    reached = r.status === 404;
  } catch {}
  try {
    const r = await get('https://en.wiktionary.org/api/rest_v1/page/definition/' + encodeURIComponent(w.replace(/ /g, '_')));
    if (r.ok) {
      const txt = h => { const d = new DOMParser().parseFromString(h, 'text/html'); d.querySelectorAll('style').forEach(x => x.remove()); return d.body.textContent.trim(); };
      const pos = ((await r.json()).en || [])
        .map(p => [p.partOfSpeech.toLowerCase(), p.definitions.map(d => [txt(d.definition), (d.examples || []).slice(0, 1).map(txt), []]).filter(d => d[0])])
        .filter(p => p[1].length);
      if (pos.length) return keep(w, pos);
    }
    if (r.ok || r.status === 404) reached = true;
  } catch {}
  return { missing: true, reached };
}
function keep(w, pos) {
  const src = 'https://en.wiktionary.org/wiki/' + encodeURIComponent(w.replace(/ /g, '_'));
  db.online[w] = { pos, src }; save();
  return { key: w, name: w, pos, web: src };
}
function dist(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return 9;
  let pp, p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i];
    for (let j = 1; j <= b.length; j++) {
      c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) c[j] = Math.min(c[j], pp[j - 2] + 1);
    }
    pp = p; p = c;
  }
  return p[b.length];
}
// Spelling suggestions. Looks among words with the same opening first, then wider:
// same first letter, swapped or missing opening letters, and sound-alikes (nife, sikology).
const SOUND = [[/^n/, 'kn'], [/^n/, 'pn'], [/^n/, 'gn'], [/^s/, 'ps'], [/^s/, 'c'], [/^c/, 's'], [/^c/, 'k'], [/^k/, 'c'], [/^k/, 'q'], [/^f/, 'ph'], [/^r/, 'wr'], [/^r/, 'rh'], [/^j/, 'g'], [/^g/, 'j'], [/^z/, 'x'], [/^i/, 'e'], [/^e/, 'i'], [/^o/, 'a'], [/^a/, 'o'], [/^u/, 'o'], [/^h/, 'wh'], [/^w/, 'wh'], [/^t/, 'pt']];
async function near(w) {
  if (w.length < 4) return [];
  const max = w.length > 7 ? 3 : 2, found = new Map();
  const scan = async (like, cost) => {
    const s = await shard(like).catch(() => ({}));
    for (const k in s) {
      if (k.includes(' ')) continue;
      const d = dist(like, k, max) + cost;
      if (d <= max && !(found.has(k) && found.get(k)[0] <= d)) found.set(k, [d, entryRow(k, s[k])]);
    }
  };
  await scan(w, 0);
  for (const [a, b] of SOUND) if (a.test(w)) await scan(w.replace(a, b), .5);
  if (![...found.values()].some(x => x[0] <= 1)) {
    const alt = [...'aeiou'].map(c => [c + w, 1]);
    alt.push([w[1] + w[0] + w.slice(2), 1], [w.slice(1), 1]);
    for (const c of 'abcdefghijklmnopqrstuvwxyz') alt.push([w[0] + c + w.slice(2), 1], [w[0] + c + w.slice(1), 1]);
    for (const [a, cost] of alt) await scan(a, a[1] === w[1] ? 0 : cost);
  }
  return [...found.values()].sort((a, b) => a[0] - b[0]).slice(0, 5).map(x => x[1]);
}
const entryRow = (key, e) => ({ key, name: e[0], pos: e[1][0][0], def: e[1][0][1][0][0] });

/* ---------- lookups and weekly words ---------- */
const logged = w => db.log.some(l => l.w === w);
const info = w => { for (let i = db.log.length - 1; i >= 0; i--) if (db.log[i].w === w) return db.log[i]; };
function record(e) {
  const last = db.log[db.log.length - 1];
  const b = elsewhere ? null : db.book, again = last && last.w === e.key && Date.now() - last.t < 6e4;
  elsewhere = false;
  if (again) { last.b = b; save(); return; }  // searched again at once, perhaps to correct the book
  db.log.push({ w: e.key, n: e.name, t: Date.now(), p: e.pos[0][0], d: e.pos[0][1][0][0], b });
  startWeek(); offerToWeek(e.key); save();
}
const thisWeek = () => db.weeks[iso(monday(new Date()))] ||= { items: [], skip: [] };
// Words that could go on this week's list: newest first, never ones already used,
// and words from earlier lists only after the fresh ones.
function pool() {
  const wk = thisWeek(), all = Object.values(db.weeks);
  const used = new Set(all.flatMap(k => k.items.filter(i => i.done).map(i => i.w)));
  const before = new Set(all.filter(k => k !== wk).flatMap(k => k.items.map(i => i.w)));
  const seen = new Set(wk.items.map(i => i.w)), out = [];
  for (let i = db.log.length - 1; i >= 0; i--) {
    const w = db.log[i].w;
    if (!seen.has(w) && !used.has(w)) { seen.add(w); out.push(w); }
  }
  return [...out.filter(w => !before.has(w)), ...out.filter(w => before.has(w))];
}
// The app picks five words once, when a week starts. After that only newly looked up
// words fill free places, so a word you remove is not replaced behind your back.
function startWeek() {
  const wk = thisWeek();
  if (wk.started || wk.items.length) return;
  wk.started = true;
  for (const w of pool()) {
    if (wk.items.length >= WEEK_SIZE) break;
    if (!wk.skip.includes(w)) wk.items.push({ w, done: 0 });
  }
}
function offerToWeek(w) {
  const wk = thisWeek();
  if (wk.items.length < WEEK_SIZE && !wk.skip.includes(w) && pool().includes(w)) wk.items.push({ w, done: 0 });
}
function leaveWeek(w) {
  const wk = thisWeek();
  wk.started = true; wk.items = wk.items.filter(i => i.w !== w);
  if (!wk.skip.includes(w)) wk.skip.push(w);
  save();
}

/* ---------- pronunciation ---------- */
const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/></svg>';
function speak(text) {
  const u = new SpeechSynthesisUtterance(text), v = speechSynthesis.getVoices();
  u.lang = 'en-GB'; u.rate = .85;
  const best = v.find(x => /en[-_]GB/i.test(x.lang) && x.localService) || v.find(x => /en[-_]GB/i.test(x.lang)) || v.find(x => /^en/i.test(x.lang));
  if (best) { u.voice = best; u.lang = best.lang; }
  u.onerror = e => { if (!/interrupted|canceled/.test(e.error)) toast('This phone has no English voice installed'); };
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}

/* ---------- more detail, written by Gemini with the user's own key ---------- */
// The key has its own storage entry so that it never ends up in a backup file.
const KEYNAME = 'enlighten-gemini-key', MODELS = ['gemini-flash-latest', 'gemini-helium'];
const aiKey = () => { try { return localStorage.getItem(KEYNAME) || ''; } catch { return ''; } };
const STR = { type: 'STRING' };
const SCHEMA = { type: 'OBJECT', required: ['say', 'note', 'examples', 'similar'], properties: {
  say: STR, note: STR, examples: { type: 'ARRAY', items: STR },
  similar: { type: 'ARRAY', items: { type: 'OBJECT', required: ['word', 'difference'], properties: { word: STR, difference: STR } } } } };
async function askGemini(e) {
  const prompt = `You are writing a dictionary entry for a reader who met this word in a book.
Word: ${JSON.stringify(e.key)}
Dictionary meaning: ${e.pos.slice(0, 3).map(p => `(${p[0]}) ${p[1][0][0]}`).join('; ')}
Use plain British English. Fill in:
- say: pronunciation as a plain respelling with the stressed syllable in capitals, like EP-i-kyoor.
- note: two or three short sentences that explain the word in everyday language, how formal, common or dated it is, where it is mostly used, and any older or second sense worth knowing.
- examples: three natural sentences using the word, each showing a different situation.
- similar: three to five similar or easily confused words, each with one short sentence on how it differs from this word.
Do not invent facts. If the word is very rare, say so.`;
  const body = JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA } });
  for (const model of MODELS) {
    let r;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': aiKey() }, body, signal: AbortSignal.timeout ? AbortSignal.timeout(45000) : undefined });
    } catch { throw Error('net'); }
    if (r.status === 404) continue;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const t = JSON.stringify(j);
      throw Error(r.status === 429 ? 'limit' : r.status === 401 || r.status === 403 || /API_KEY|API key/i.test(t) ? 'key' : 'busy');
    }
    try {
      const m = JSON.parse(j.candidates[0].content.parts.filter(p => !p.thought).map(p => p.text || '').join(''));
      const s = x => typeof x === 'string' ? x.trim() : '';
      const out = { say: s(m.say), note: s(m.note), examples: (m.examples || []).map(s).filter(Boolean).slice(0, 4),
        similar: (m.similar || []).map(x => [s(x.word), s(x.difference)]).filter(x => x[0] && x[1]).slice(0, 6) };
      if (!out.note) throw 0;
      return out;
    } catch { throw Error('busy'); }
  }
  throw Error('busy');
}
const PROBLEM = { net: 'More detail needs the internet. Connect and try again.', limit: 'Google\u2019s free limit has been reached for now. Try again later.', busy: 'Google could not write this one. Try again in a moment.', key: 'Google did not accept this key. Check it and paste it again.' };
const keyForm = msg => `<form id="kf" autocomplete="off"><p class="note" style="padding-bottom:0">${msg ? esc(msg) : 'More detail is written by Google Gemini. It needs a key of your own, once. Google has a free tier, and may use what is sent on it to improve its products.'}</p>
  <ol class="steps"><li data-n="1">Open <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a> and create an API key.</li><li data-n="2">Copy it and paste it here. It is saved only on this phone.</li></ol>
  <label class="field" style="margin-top:0">Gemini key<input name="k" type="password" required autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done"></label>
  <div class="acts" style="margin-top:14px"><button class="btn main">Save and continue</button><button type="button" class="btn" data-act="moreCancel">Cancel</button></div></form>`;
function moreHtml(e) {
  const m = has(db.more, e.key) && db.more[e.key];
  if (!m) return '<h2>More detail</h2><div id="more"><p class="note" style="padding:0 0 12px">How it is used, more examples and how similar words differ.</p><button class="btn" data-act="more">Get more detail</button></div>';
  return `<h2>In everyday use</h2><p class="txt">${esc(m.note)}</p>` + (m.examples.length ? `<h2>Examples</h2>${m.examples.map(x => `<span class="ex">\u201c${esc(x.replace(/^["\u201c]|["\u201d]$/g, ''))}\u201d</span>`).join('')}` : '') +
    (m.similar.length ? `<h2>Similar words</h2><dl>${m.similar.map(([w, d]) => `<div><dt><a href="${link(w.toLowerCase())}">${esc(w)}</a></dt><dd>${esc(d)}</dd></div>`).join('')}</dl>` : '') +
    '<p class="src" style="margin-top:14px">These sections are written by Google Gemini and can contain mistakes.</p>';
}
async function getMore() {
  const e = main._e, box = $('#more'), my = tick; if (!e || !box) return;
  if (!aiKey()) { box.innerHTML = keyForm(); return; }
  box.innerHTML = '<p class="note" style="padding:0">Writing\u2026</p>';
  try {
    const m = await askGemini(e); db.more[e.key] = m; save();
    if (my === tick && main._e === e) showWord(e.key, main._all);
  } catch (err) {
    if (my !== tick || !$('#more')) return;
    const t = PROBLEM[err.message] || PROBLEM.busy;
    $('#more').innerHTML = err.message === 'key' ? keyForm(t) : `<p class="note" style="padding:0 0 12px">${t}</p><button class="btn" data-act="more">Try again</button>`;
  }
}

/* ---------- light and dark ---------- */
const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.3M12 19.2v2.3M2.5 12h2.3M19.2 12h2.3M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.2A8.2 8.2 0 0 1 9.8 4 8.2 8.2 0 1 0 20 14.2z"/></svg>';
// Light unless the user switched; index.html restores the last choice before anything is drawn.
const isDark = () => document.documentElement.dataset.theme === 'dark';
function showTheme() {
  const d = isDark(), b = $('#theme');
  b.innerHTML = d ? SUN : MOON; b.setAttribute('aria-label', d ? 'Switch to light mode' : 'Switch to dark mode');
  $('meta[name=theme-color]').content = d ? '#1B1C1B' : '#E9E1D2';
}
$('#theme').addEventListener('click', () => {
  const t = isDark() ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('enlighten-theme', t); } catch {}
  showTheme();
});
showTheme();

/* ---------- books ---------- */
const book = id => id ? db.books.find(b => b.id === id) : undefined;
const bookWords = id => { const m = new Map(); for (const l of db.log) if (l.b === id && !m.has(l.w)) m.set(l.w, l); return [...m.values()].reverse(); };
function setBook(title, author) {
  const same = db.books.find(b => b.t.toLowerCase() === title.toLowerCase() && (!author || !b.a || b.a.toLowerCase() === author.toLowerCase()));
  if (same) { if (author) same.a = author; return readBook(same.id); }
  const id = 'b' + Date.now();
  db.books.push({ id, t: title, a: author, s: Date.now() }); readBook(id);
}
function readBook(id) { db.book = id; elsewhere = false; save(); }
// Switch under the search bar. Off applies to one word, then it turns itself on again.
let elsewhere = false;
function showSwitch() {
  const b = book(db.book), s = $('#src');
  s.hidden = !b; if (!b) return;
  s.setAttribute('aria-checked', !elsewhere);
  s.firstElementChild.textContent = elsewhere ? 'Not from a book' : 'From ' + b.t;
}

/* ---------- screens ---------- */
let tick = 0, view = { mode: 'week', off: 0, bar: -1 }, caching = -1, installer = null;
const nw = n => `${n} ${n === 1 ? 'word' : 'words'}`;
const link = w => '#/w/' + encodeURIComponent(w);
function toast(t) {
  const e = $('#toast'); e.textContent = t; e.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('show'), 2600);
}
function setMode(tab, typing) {
  const c = document.body.classList;
  c.remove('home', 'word', 'words', 'week', 'books', 'kb'); c.add(tab); c.toggle('typing', !!typing);
  showSwitch();
  document.querySelectorAll('#nav a').forEach(a => a.dataset.tab === (tab === 'word' ? 'home' : tab) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
}
const sug = r => `<button class="sug" data-open="${esc(r.key)}"><b>${esc(r.name)}</b><em>[${esc(r.pos)}]</em><span>${esc(r.def)}</span></button>`;

function route() {
  tick++;
  let [, a, b] = location.hash.split('/');
  window.scrollTo(0, 0);
  if (a === 'w' && b) {
    try { b = decodeURIComponent(b); } catch {}
    setMode('word'); q.value = b; $('#clear').hidden = false;
    return showWord(b);
  }
  if (a === 'words') { setMode('words'); return showWords(); }
  if (a === 'books') { setMode('books'); return b ? showBook(b) : showBooks(); }
  if (a === 'week') { setMode('week'); return showWeek(); }
  q.value = ''; $('#clear').hidden = true; setMode('home'); showHome();
}
function showHome() {
  const n = new Set(db.log.map(l => l.w)).size, d = new Date();
  $('#strip').innerHTML = `<span>${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()}</span><span>${nw(n)}</span>`;
  main.innerHTML = (installer ? '<div class="acts"><button class="btn" data-act="install">Install on this phone</button></div>' : '') +
    (caching >= 0 && caching < 100 ? `<p class="note">Saving the dictionary for offline use: ${caching}%</p>` : '');
}
const idleHome = () => document.body.matches('.home:not(.typing)');
async function typing() {
  const my = ++tick, w = norm(q.value);
  $('#clear').hidden = !q.value; setMode('home', !!q.value);
  if (!q.value) return showHome();
  if (!w) { main.innerHTML = ''; return; }
  try {
    const s = await shard(w), hit = w.length > 1 ? await local(w) : null;
    if (my !== tick) return;
    const rows = Object.keys(s).filter(k => k.startsWith(w) && k !== w && (!hit || k !== hit.key))
      .sort((a, b) => a.includes(' ') - b.includes(' ') || a.length - b.length || (a < b ? -1 : 1)).slice(0, 6).map(k => entryRow(k, s[k]));
    if (hit) rows.unshift({ key: hit.key, name: hit.name, pos: hit.pos[0][0], def: hit.pos[0][1][0][0] });
    let h = rows.map(sug).join('');
    if (!h) {
      const m = await near(w); if (my !== tick) return;
      h = (m.length ? '<p class="note">Did you mean</p>' + m.map(sug).join('') : '') + `<p class="note">Press search to look up \u201c${esc(w)}\u201d online.</p>`;
    }
    main.innerHTML = h;
  } catch {
    if (my === tick) main.innerHTML = '<p class="note">The dictionary has not finished saving to this phone. Connect to the internet and try again.</p>';
  }
}
async function open(raw) {
  const w = norm(raw); if (!w) return;
  q.blur();
  const my = ++tick; let e;
  try { e = await local(w); } catch {}
  if (my !== tick) return;
  if (!e) {
    setMode('word'); main.innerHTML = '<p class="note">Looking online\u2026</p>';
    e = await online(w); if (my !== tick) return;
  }
  if (e.missing) return showMissing(w, e.reached);
  record(e);
  if (location.hash === link(e.key)) route(); else location.hash = link(e.key);
}
async function showMissing(w, reached) {
  const my = tick, m = await near(w).catch(() => []); if (my !== tick) return;
  main.innerHTML = `<h1 class="head">${esc(w)}</h1><p class="note">${reached ? 'No definition found. Check the spelling.' : 'This word is not in the built-in dictionary, and the online one could not be reached. Connect to the internet and try again.'}</p>` +
    (m.length ? '<h2>Did you mean</h2>' + m.map(sug).join('') : '');
  fit();
}
function fit() {
  const h = $('.head'); if (!h) return;
  h.style.whiteSpace = 'nowrap'; h.style.fontSize = '100px';
  const size = Math.min(92, 98 * main.clientWidth / h.offsetWidth);
  h.style.fontSize = Math.max(34, size) + 'px';
  if (size < 34) h.style.whiteSpace = 'normal';
}
async function showWord(w, all) {
  const my = tick; let e;
  try { e = await local(w); } catch {}
  if (my !== tick) return;
  if (!e) {
    main.innerHTML = '<p class="note">Looking online\u2026</p>';
    e = await online(w); if (my !== tick) return;
  }
  if (e.missing) return showMissing(w, e.reached);
  let hidden = 0; const syn = [], ai = has(db.more, e.key) && db.more[e.key], said = e.say || (ai && ai.say);
  const body = e.pos.map(([pos, ss]) => {
    const show = all ? ss : ss.slice(0, 3);
    hidden += ss.length - show.length;
    show.forEach(s => s[2].forEach(x => { if (!syn.includes(x)) syn.push(x); }));
    return `<span class="pos">[${esc(pos)}]</span><ol class="${ss.length === 1 ? 'one' : ''}">` +
      show.map((s, i) => `<li data-n="${i + 1}">${esc(s[0])}${s[1].map(x => `<span class="ex">\u201c${esc(x)}\u201d</span>`).join('')}</li>`).join('') + '</ol>';
  }).join('');
  const inLog = logged(e.key), wk = thisWeek().items.some(i => i.w === e.key);
  main.innerHTML = `<h1 class="head">${esc(e.name)}<i class="dot"></i></h1><div class="say">${'speechSynthesis' in window ? `<button data-act="speak" aria-label="Hear ${esc(e.name)}">${SPEAKER}</button>` : ''}${said ? `<span>${esc(said)}</span>` : ''}</div>${body}` +
    (hidden ? `<button class="more" data-act="all">Show ${hidden} more ${hidden === 1 ? 'meaning' : 'meanings'}</button>` : '') +
    moreHtml(e) +
    (syn.length && !(ai && ai.similar.length) ? `<h2>See also</h2><div class="syn">${syn.slice(0, all ? 40 : 12).map(s => `<a href="${link(s.toLowerCase())}">${esc(s)}</a>`).join('')}</div>` : '') +
    '<div class="acts">' + (inLog
      ? `<button class="btn ${wk ? 'on' : ''}" data-act="wk" aria-pressed="${wk}">${wk ? 'In this week\u2019s words' : 'Add to this week'}</button><button class="btn quiet" data-act="del">Remove from my words</button>`
      : '<button class="btn" data-act="add">Add to my words</button>') + '</div>' +
    (e.web ? `<p class="src">From <a href="${esc(e.web)}" target="_blank" rel="noopener">Wiktionary</a>, CC BY-SA</p>` : '');
  main._e = e; main._all = all; fit();
}

function period() {
  const n = new Date(), buckets = []; let a, b, title;
  if (view.mode === 'week') {
    a = monday(n); a.setDate(a.getDate() + 7 * view.off);
    b = new Date(a); b.setDate(b.getDate() + 7);
    const e = new Date(b); e.setDate(e.getDate() - 1);
    title = view.off ? `${fmt(a, { day: 'numeric', month: 'short' })} \u2013 ${fmt(e, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'This week';
  } else if (view.mode === 'month') {
    a = new Date(n.getFullYear(), n.getMonth() + view.off, 1); b = new Date(a.getFullYear(), a.getMonth() + 1, 1);
    title = fmt(a, { month: 'long', year: 'numeric' });
  } else {
    a = new Date(n.getFullYear() + view.off, 0, 1); b = new Date(a.getFullYear() + 1, 0, 1); title = String(a.getFullYear());
  }
  for (let d = new Date(a), i = 0; d < b; i++) {
    const s = new Date(d);
    if (view.mode === 'year') {
      d.setMonth(d.getMonth() + 1);
      buckets.push({ s, e: new Date(d), l: fmt(s, { month: 'narrow' }), full: 'in ' + fmt(s, { month: 'long' }) });
    } else {
      d.setDate(d.getDate() + 1);
      buckets.push({ s, e: new Date(d), l: view.mode === 'week' ? fmt(s, { weekday: 'short' }) : i % 7 ? '' : String(i + 1), full: 'on ' + fmt(s, { weekday: 'long', day: 'numeric', month: 'long' }) });
    }
  }
  return { a, b, title, buckets };
}
const CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const wordRow = (l, showBookName) => `<div class="row mine"><a href="${link(l.w)}"><b>${esc(l.n)}</b><p>${esc(l.d)}</p>${showBookName && book(l.b) ? `<em>${esc(book(l.b).t)}</em>` : ''}</a><small>${fmt(new Date(l.t), { day: 'numeric', month: 'short' })}</small><button class="swap" data-forget="${esc(l.w)}" aria-label="Remove ${esc(l.n)} from my words">${CROSS}</button></div>`;
function bookTally(list) {
  const n = new Map(); let none = 0;
  for (const l of list) if (book(l.b)) n.set(l.b, (n.get(l.b) || 0) + 1); else none++;
  if (!n.size) return '';
  return '<h2>Books</h2>' + [...n].sort((a, b) => b[1] - a[1]).map(([id, c]) => `<a class="row" href="#/books/${esc(id)}"><b>${esc(book(id).t)}</b><small>${nw(c)}</small></a>`).join('') +
    (none ? `<div class="row"><span>No book</span><small>${nw(none)}</small></div>` : '') + '<h2>Words</h2>';
}
const bookForm = (b, label, cancel) => `<form id="bf" data-id="${b ? esc(b.id) : ''}" autocomplete="off"><label class="field">Title<input name="t" required maxlength="200" autocapitalize="words" enterkeyhint="next" value="${b ? esc(b.t) : ''}"></label>
  <label class="field">Author (optional)<input name="a" maxlength="200" autocapitalize="words" enterkeyhint="done" value="${b ? esc(b.a) : ''}"></label>
  <div class="acts"><button class="btn main">${label}</button>${cancel ? '<button type="button" class="btn" data-act="cancelBook">Cancel</button>' : ''}</div></form>`;
function showBooks(form) {
  document.body.classList.remove('kb');
  const b = book(db.book), past = db.books.filter(x => x !== b).sort((x, y) => y.s - x.s), n = b && bookWords(b.id).length;
  main.innerHTML = (form === 'change' ? `<p class="lab">New book</p>${bookForm(null, 'Start reading', true)}`
    : b ? `<p class="lab">Reading now</p><h1 class="title">${esc(b.t)}<i class="dot"></i></h1>${b.a ? `<p class="by">${esc(b.a)}</p>` : ''}
      <p class="note">${nw(n)} looked up since ${fmt(new Date(b.s), { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <div class="acts" style="margin-top:6px"><button class="btn main" data-act="changeBook">Change book</button>${n ? `<a class="btn" href="#/books/${esc(b.id)}">See words</a>` : `<a class="btn" href="#/books/${esc(b.id)}">Edit</a>`}</div>`
    : `<p class="lab">What are you reading?</p><p class="note" style="padding:6px 0 0">New words are saved under this book until you change it.</p>${bookForm(null, 'Start reading')}`) +
    (past.length && form !== 'change' ? '<h2 style="margin-top:36px">Earlier books</h2>' : past.length ? '<h2 style="margin-top:36px">Or go back to</h2>' : '') +
    past.map(x => form === 'change' ? `<button class="sug" data-read="${esc(x.id)}"><b>${esc(x.t)}</b><span>${esc(x.a || '')}</span></button>`
      : `<a class="row" href="#/books/${esc(x.id)}"><div><b>${esc(x.t)}</b>${x.a ? `<p>${esc(x.a)}</p>` : ''}</div><small>${nw(bookWords(x.id).length)}</small></a>`).join('');
}
function showBook(id, edit) {
  document.body.classList.remove('kb');
  const b = book(id); if (!b) { location.hash = '#/books'; return; }
  main._book = id;
  const list = bookWords(id), now = db.book === id;
  main.innerHTML = edit ? `<p class="lab">Edit book</p>${bookForm(b, 'Save', true)}` :
    `<p class="lab">${now ? 'Reading now' : `Started ${fmt(new Date(b.s), { day: 'numeric', month: 'long', year: 'numeric' })}`}</p><h1 class="title">${esc(b.t)}<i class="dot"></i></h1>${b.a ? `<p class="by">${esc(b.a)}</p>` : ''}
    <p class="note">${nw(list.length)} looked up</p>${list.map(l => wordRow(l)).join('')}
    <div class="acts">${now ? '<button class="btn" data-act="stopBook">Stop reading</button>' : '<button class="btn" data-act="readBook">Read this now</button>'}<button class="btn" data-act="editBook">Edit</button><button class="btn quiet" data-act="delBook">Remove book</button></div>`;
}
function showWords() {
  const { a, b, title, buckets } = period(), first = new Map();
  for (const l of db.log) if (l.t >= a && l.t < b && !first.has(l.w)) first.set(l.w, l);
  const list = [...first.values()];
  buckets.forEach(k => { k.n = list.filter(l => l.t >= k.s && l.t < k.e).length; });
  const max = Math.max(1, ...buckets.map(k => k.n)), sel = buckets[view.bar];
  const rows = (sel ? list.filter(l => l.t >= sel.s && l.t < sel.e) : list).reverse();
  const earliest = db.log.reduce((m, l) => Math.min(m, l.t), Infinity);
  main.innerHTML = `<div class="seg" role="group" aria-label="Period">${['week', 'month', 'year'].map(m => `<button data-mode="${m}" aria-pressed="${m === view.mode}">${m[0].toUpperCase() + m.slice(1)}</button>`).join('')}</div>
  <div class="per"><button data-off="-1" aria-label="Earlier" ${earliest >= +a ? 'disabled' : ''}>\u2190</button><span>${title}</span><button data-off="1" aria-label="Later" ${view.off >= 0 ? 'disabled' : ''}>\u2192</button></div>
  <p class="big">${list.length}</p><p class="lab">${sel ? `${nw(sel.n)} ${sel.full}` : list.length === 1 ? 'word looked up' : 'words looked up'}</p>` +
  (list.length ? `<div class="bars">${buckets.map((k, i) => `<button data-bar="${i}" aria-pressed="${i === view.bar}" title="${nw(k.n)} ${k.full}" aria-label="${nw(k.n)} ${k.full}"><i style="height:${k.n / max * 100}%"></i></button>`).join('')}</div><div class="ax" aria-hidden="true">${buckets.map(k => `<span>${k.l}</span>`).join('')}</div>` : '') +
  bookTally(rows) +
  (rows.map(l => wordRow(l, true)).join('') || `<p class="note">${db.log.length ? 'No words here.' : 'Words you look up will be listed here.'}</p>`) +
  `<h2>Backup</h2><p class="note" style="padding:0">Your words are saved only on this phone. Save a copy before you change phones.</p>
  <div class="acts" style="margin-top:14px"><button class="btn" data-act="export">Save backup</button><button class="btn" data-act="import">Restore</button></div>` +
  (aiKey() ? '<h2>Gemini key</h2><p class="note" style="padding:0">Saved on this phone for More detail. It is not included in backups.</p><div class="acts" style="margin-top:14px"><button class="btn" data-act="dropKey">Remove key</button></div>' : '') +
  `<p class="src">Enlighten version ${APP_VERSION}</p>`;
}
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5.5 5.5L20 6.5"/></svg>';
const SWAP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h15l-4-4M20 16H5l4 4"/></svg>';
function showWeek() {
  startWeek(); save();
  const cur = iso(monday(new Date())), items = thisWeek().items, done = items.filter(i => i.done).length, spare = pool().length;
  const past = Object.keys(db.weeks).filter(k => k !== cur && db.weeks[k].items.some(i => i.done)).sort().reverse();
  const name = w => (info(w) || { n: w }).n;
  main.innerHTML = `<p class="lab">Words of week ${weekNo(new Date())}</p>` + (items.length ? `<p class="big">${done}/${items.length}</p><p class="lab" style="margin-bottom:18px">used in everyday life</p>` : '') +
    (items.map((i, n) => `<div class="item ${i.done ? 'done' : ''}"><button class="tick" role="checkbox" aria-checked="${!!i.done}" aria-label="Used ${esc(name(i.w))}" data-tick="${n}">${CHECK}</button>` +
      `<a href="${link(i.w)}"><b>${esc(name(i.w))}</b><p>${esc((info(i.w) || { d: '' }).d)}</p></a>` +
      '<div class="side">' + (!i.done && spare ? `<button class="swap" data-swap="${n}" aria-label="Swap ${esc(name(i.w))} for another word">${SWAP}</button>` : '') + `<button class="swap" data-drop="${esc(i.w)}" aria-label="Remove ${esc(name(i.w))} from this week">${CROSS}</button></div></div>`).join('') ||
      '<p class="note">No words on this week\u2019s list. Words you look up will appear here, up to five a week.</p>') +
    (past.length ? '<h2>Earlier weeks</h2>' + past.map(k => `<div class="row"><div>${db.weeks[k].items.filter(i => i.done).map(i => `<a href="${link(i.w)}">${esc(name(i.w))}</a>`).join(', ')}</div><small>Week ${weekNo(new Date(k + 'T12:00'))}</small></div>`).join('') : '');
}

/* ---------- actions ---------- */
const acts = {
  speak: () => speak(main._e.name),
  more: getMore,
  moreCancel() { showWord(main._e.key, main._all); },
  dropKey() { if (confirm('Remove your Gemini key from this phone?')) { localStorage.removeItem(KEYNAME); showWords(); toast('Key removed'); } },
  all: () => showWord(main._e.key, true),
  add() { record(main._e); showWord(main._e.key); toast('Added to your words'); },
  wk() {
    const wk = thisWeek(), w = main._e.key, i = wk.items.findIndex(x => x.w === w);
    if (i < 0) { wk.items.push({ w, done: 0 }); wk.skip = wk.skip.filter(x => x !== w); toast('Added to this week'); }
    else { leaveWeek(w); toast('Removed from this week'); }
    save(); showWord(w);
  },
  del() {
    if (forget(main._e.key, main._e.name)) showWord(main._e.key);
  },
  export() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(db)], { type: 'application/json' }));
    a.download = `enlighten-backup-${iso(new Date())}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 6e4); toast('Backup saved to Downloads');
  },
  import() {
    const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json';
    f.onchange = async () => {
      try { restore(JSON.parse(await f.files[0].text())); showWords(); toast('Backup restored'); }
      catch { toast('That file is not an Enlighten backup'); }
    };
    f.click();
  },
  changeBook() { showBooks('change'); main.querySelector('input').focus(); },
  cancelBook() { route(); },
  editBook() { showBook(main._book, true); },
  readBook() { readBook(main._book); location.hash = '#/books'; toast('New words go under this book'); },
  stopBook() { db.book = null; save(); location.hash = '#/books'; },
  delBook() {
    const b = book(main._book);
    if (!confirm(`Remove \u201c${b.t}\u201d from your books? Its words stay in My words.`)) return;
    db.log.forEach(l => { if (l.b === b.id) l.b = null; });
    db.books = db.books.filter(x => x !== b); if (db.book === b.id) db.book = null;
    save(); location.hash = '#/books'; toast('Book removed');
  },
  async install() { const p = installer; installer = null; await p.prompt(); showHome(); }
};
// Removes a word completely: every lookup of it, and its place in the weekly lists.
function forget(w, name) {
  if (!confirm(`Remove \u201c${name}\u201d from your words?`)) return false;
  thisWeek().started = true;
  db.log = db.log.filter(l => l.w !== w);
  Object.values(db.weeks).forEach(k => { k.items = k.items.filter(i => i.w !== w); });
  save(); toast('Removed'); return true;
}
function restore(j) {
  if (!Array.isArray(j.log) || !j.log.every(l => typeof l.w === 'string' && typeof l.t === 'number') ||
    !Object.values(j.weeks || {}).every(k => Array.isArray(k.items) && Array.isArray(k.skip))) throw Error('format');
  if (j.books && !(Array.isArray(j.books) && j.books.every(b => typeof b.id === 'string' && typeof b.t === 'string'))) throw Error('format');
  for (const b of j.books || []) if (!book(b.id)) db.books.push(b);
  db.book ||= j.book || null;
  const seen = new Set(db.log.map(l => l.w + l.t));
  db.log = db.log.concat(j.log.filter(l => !seen.has(l.w + l.t))).sort((x, y) => x.t - y.t);
  for (const k in j.weeks || {}) {
    const mine = db.weeks[k];
    if (!mine || !mine.items.length) { db.weeks[k] = j.weeks[k]; continue; }
    for (const i of j.weeks[k].items) {
      const m = mine.items.find(x => x.w === i.w);
      if (m) m.done ||= i.done; else if (i.done) mine.items.push(i);
    }
  }
  db.online = Object.assign({}, j.online, db.online);
  for (const w in j.more || {}) { const m = j.more[w]; if (m && typeof m.note === 'string' && Array.isArray(m.examples) && Array.isArray(m.similar) && !has(db.more, w)) db.more[w] = m; }
  save();
}
main.addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.open) open(d.open);
  else if (d.act) acts[d.act]();
  else if (d.mode) { view = { mode: d.mode, off: 0, bar: -1 }; showWords(); }
  else if (d.off) { view.off += +d.off; view.bar = -1; showWords(); }
  else if (d.bar) { view.bar = view.bar === +d.bar ? -1 : +d.bar; showWords(); }
  else if (d.tick) {
    const i = thisWeek().items[d.tick]; i.done = i.done ? 0 : Date.now(); save(); showWeek();
    main.querySelector(`[data-tick="${d.tick}"]`).focus({ preventScroll: true });
  } else if (d.forget) { if (forget(d.forget, info(d.forget).n)) { if (document.body.classList.contains('books')) showBook(main._book); else { view.bar = -1; showWords(); } } }
  else if (d.read) { readBook(d.read); showBooks(); }
  else if (d.drop) { leaveWeek(d.drop); showWeek(); toast('Removed from this week'); }
  else if (d.swap) {
    const wk = thisWeek(), old = wk.items[d.swap].w, p = pool();
    let next = p.find(w => !wk.skip.includes(w));
    if (!next) { wk.skip = []; next = p[p.length - 1]; }
    if (next) { wk.items[d.swap] = { w: next, done: 0 }; wk.skip = wk.skip.filter(x => x !== next).concat(old); save(); showWeek(); }
  }
});
main.addEventListener('submit', ev => {
  ev.preventDefault();
  const f = ev.target;
  if (f.id === 'kf') {
    try { localStorage.setItem(KEYNAME, f.k.value.trim()); } catch { return toast('Could not save the key'); }
    document.body.classList.remove('kb'); return getMore();
  }
  const t = f.t.value.trim(), a = f.a.value.trim(); if (!t) return;
  if (f.dataset.id) { Object.assign(book(f.dataset.id), { t, a }); save(); showBook(f.dataset.id); }
  else { setBook(t, a); showBooks(); window.scrollTo(0, 0); }
});
main.addEventListener('focusin', e => { if (e.target.matches('input')) document.body.classList.add('kb'); });
main.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement.matches('input')) document.body.classList.remove('kb'); }, 120));
$('#src').addEventListener('mousedown', e => e.preventDefault());  // keeps the keyboard open
$('#src').addEventListener('click', () => { elsewhere = !elsewhere; showSwitch(); });
q.addEventListener('input', typing);
q.addEventListener('focus', () => { document.body.classList.add('kb'); if (document.body.classList.contains('word')) q.select(); });
q.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== q) document.body.classList.remove('kb'); }, 120));
$('#form').addEventListener('submit', e => { e.preventDefault(); open(q.value); });
$('#clear').addEventListener('click', () => {
  q.value = '';
  if (location.hash.startsWith('#/w/')) location.hash = '#/'; else typing();
  q.focus();
});
$('#nav').addEventListener('click', e => { const a = e.target.closest('a'); if (a && a.getAttribute('href') === (location.hash || '#/')) route(); });
window.addEventListener('hashchange', route);
window.addEventListener('resize', fit);
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; if (idleHome()) showHome(); });
window.addEventListener('appinstalled', () => { installer = null; if (idleHome()) showHome(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && idleHome()) showHome(); });
route(); document.fonts?.ready.then(fit);

/* ---------- offline copy ---------- */
if ('serviceWorker' in navigator) window.addEventListener('load', async () => {
  try {
    const reg = await navigator.serviceWorker.register('sw.js');
    // An installed app often stays open for days: look for updates whenever it is opened again.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    navigator.storage?.persist?.();
    const c = await caches.open('enlighten-dict-2'), have = new Set((await c.keys()).map(r => new URL(r.url).pathname.split('/').pop()));
    const todo = Array.from({ length: DICT.files }, (_, i) => String(i).padStart(3, '0') + '.json').filter(f => !have.has(f));
    let left = todo.length; if (!left) return;
    const upd = () => { caching = Math.floor(100 * (DICT.files - left) / DICT.files); if (idleHome()) showHome(); };
    upd();
    await Promise.all([0, 1, 2, 3].map(async () => { while (todo.length) { await c.add(new Request('dict/' + todo.shift(), { cache: 'reload' })); left--; upd(); } }));
  } catch (e) { caching = -1; console.warn('offline copy incomplete', e); if (idleHome()) showHome(); }
});
