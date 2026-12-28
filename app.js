'use strict';
const $ = s => document.querySelector(s), main = $('#main'), q = $('#q');
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const APP_VERSION = 6;  // keep in step with VERSION in sw.js
const DAY = 864e5;

/* ---------- saved data (stays on this phone) ---------- */
const KEY = 'enlighten';  // the app's first name: changing it would lose saved words
const blank = () => ({ v: 1, log: [], weeks: {}, online: {}, books: [], book: null, notes: {} });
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
  const wk = thisWeek(); wk.hide = (wk.hide || []).filter(x => x !== e.key); save();
}
// Every word looked up in a week is on that week's list. A week only stores the ticks (done),
// words added by hand (a) and words taken off the list (hide).
const weekKey = off => { const d = monday(new Date()); d.setDate(d.getDate() + 7 * off); return iso(d); };
const weekOf = k => db.weeks[k] ||= { items: [], skip: [] };
const thisWeek = () => weekOf(weekKey(0));
function weekWords(k) {
  const a = new Date(k + 'T00:00'), b = new Date(a); b.setDate(b.getDate() + 7);
  const wk = db.weeks[k] || { items: [] }, when = new Map(), inside = t => t >= a && t < b;
  for (const i of wk.items) if (inside(i.a)) when.set(i.w, i.a); else if (inside(i.done)) when.set(i.w, i.done);
  for (const l of db.log) if (inside(l.t)) when.set(l.w, l.t);
  return [...when].filter(([w]) => !(wk.hide || []).includes(w)).sort((x, y) => x[1] - y[1])
    .map(([w, t]) => ({ w, t, done: (wk.items.find(i => i.w === w) || {}).done || 0 }));
}
function leaveWeek(k, w) {
  const wk = weekOf(k);
  wk.items = wk.items.filter(i => i.w !== w); wk.hide = [...new Set([...(wk.hide || []), w])]; save();
}

/* ---------- notes ---------- */
const note = w => has(db.notes, w) ? db.notes[w] : '';
const PEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19zM13.5 7l3.5 3.5"/></svg>';
// The note under a word in This week and My words: tap it to write or change it.
const noteIn = (w, edit) => edit
  ? `<textarea class="nt" rows="3" maxlength="2000" aria-label="Note" placeholder="Where you read it, what it reminds you of\u2026">${esc(note(w))}</textarea><button class="btn main" data-noted="${esc(w)}">Done</button>`
  : note(w) ? `<button class="nl" data-note="${esc(w)}" aria-label="Edit note: ${esc(note(w))}">${PEN}<span>${esc(note(w))}</span></button>`
  : `<button class="nl add" data-note="${esc(w)}">${PEN}<span>Add a note</span></button>`;
const noteBox = w => `<div class="nb" data-w="${esc(w)}">${noteIn(w)}</div>`;
function editNote(w, box) {
  main.querySelectorAll('.nb').forEach(b => { if (b.querySelector('textarea')) b.innerHTML = noteIn(b.dataset.w); });
  if (!box) return;
  box.innerHTML = noteIn(w, true);
  const t = box.querySelector('textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length);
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

/* ---------- detail: sentences, plainer meaning, origin (tools/build_detail.py) ---------- */
try { localStorage.removeItem('enlighten-gemini-key'); } catch {}  // left over from version 3
const extra = {};
async function detail(e) {
  const f = e.web ? undefined : fileOf(e.key); if (f === undefined) return {};
  const s = await (extra[f] ||= fetch(`detail/${String(f).padStart(3, '0')}.json`)
    .then(r => { if (!r.ok) throw Error(r.status); return r.json(); }).catch(() => { delete extra[f]; return {}; }));
  return has(s, e.key) ? s[e.key] : {};
}
// Marks the word itself inside a sentence.
function sentence(t, w) {
  const stem = (w.length > 5 ? w.slice(0, -1) : w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), m = t.match(new RegExp(`(?<![\\w-])${stem}[\\w-]*`, 'i'));
  t = m ? esc(t.slice(0, m.index)) + `<mark>${esc(m[0])}</mark>` + esc(t.slice(m.index + m[0].length)) : esc(t);
  return `<span class="ex">\u201c${t}\u201d</span>`;
}
function detailHtml(x, w, many) {
  const all = x.x || [], quote = y => typeof y[1] === 'string' && y[1], plain = all.filter(y => !quote(y)), books = all.filter(quote), ids = plain.filter(y => y[1]);
  const tag = p => many ? `<i class="pos in">[${esc(p)}]</i> ` : '';
  const h = (x.d ? `<h2>In other words</h2>${x.d.map(([p, g]) => `<p class="txt">${tag(p)}${g.map(esc).join('<br>')}</p>`).join('')}` : '') +
    (plain.length ? `<h2>In a sentence</h2>${plain.map(y => sentence(y[0], w)).join('')}` : '') +
    (books.length ? `<h2>In books</h2>${books.map(y => sentence(y[0], w) + `<span class="cite">${esc(y[1])}</span>`).join('')}` : '') +
    (x.f ? `<h2>Forms</h2><p class="txt">${x.f.map(([l, f]) => `<span class="form"><small>${esc(l)}</small> ${esc(f)}</span>`).join(' ')}</p>` : '') +
    (x.n ? `<h2>Opposites</h2><div class="syn">${x.n.map(s => `<a href="${link(s.toLowerCase())}">${esc(s)}</a>`).join('')}</div>` : '') +
    (x.o ? `<h2>Where it comes from</h2><p class="txt">${esc(x.o)}</p>` : '');
  const from = [];
  if (x.d || x.f || x.n || x.o || x.y || x.l || books.length || plain.length > ids.length) from.push(`<a href="https://en.wiktionary.org/wiki/${encodeURIComponent(w.replace(/ /g, '_'))}" target="_blank" rel="noopener">Wiktionary</a>, CC BY-SA`);
  if (ids.length) from.push(`Tatoeba, CC BY (${ids.map(y => `<a href="https://tatoeba.org/sentences/show/${+y[1]}" target="_blank" rel="noopener">${+y[1]}</a>`).join(', ')})`);
  return [h, from.length ? `<p class="src">Extra detail from ${from.join(' and ')}</p>` : ''];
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
  const b = book(db.book), s = $('#src'), many = db.books.length > 1;
  // With two or more books, pick one from a row of buttons instead of the on/off switch.
  $('#bks').hidden = !many;
  $('#bks').innerHTML = many ? [...db.books].sort((x, y) => y.s - x.s).map(x => `<button type="button" data-bk="${esc(x.id)}" aria-pressed="${x === b && !elsewhere}">${esc(x.t)}</button>`).join('') +
    `<button type="button" data-bk="" aria-pressed="${!b || elsewhere}">No book</button>` : '';
  s.hidden = !b || many; if (s.hidden) return;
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
  const x = await detail(e); if (my !== tick) return;
  let hidden = 0; const syn = [], said = e.say || x.y, [more, credit] = detailHtml(x, e.key, e.pos.length > 1);
  const body = e.pos.map(([pos, ss]) => {
    const show = all ? ss : ss.slice(0, 3);
    hidden += ss.length - show.length;
    show.forEach(s => s[2].forEach(x => { if (!syn.includes(x)) syn.push(x); }));
    const lab = (x.l || []).find(l => l[0] === pos);
    return `<span class="pos">[${esc(pos)}]${lab ? ` <small>${esc(lab[1].join(', '))}</small>` : ''}</span><ol class="${ss.length === 1 ? 'one' : ''}">` +
      show.map((s, i) => `<li data-n="${i + 1}">${esc(s[0])}${s[1].map(x => `<span class="ex">\u201c${esc(x)}\u201d</span>`).join('')}</li>`).join('') + '</ol>';
  }).join('');
  const inLog = logged(e.key), wk = weekWords(weekKey(0)).some(i => i.w === e.key);
  main.innerHTML = `<h1 class="head">${esc(e.name)}<i class="dot"></i></h1><div class="say">${'speechSynthesis' in window ? `<button data-act="speak" aria-label="Hear ${esc(e.name)}">${SPEAKER}</button>` : ''}${said ? `<span>${esc(said)}</span>` : ''}</div>${body}` +
    (hidden ? `<button class="more" data-act="all">Show ${hidden} more ${hidden === 1 ? 'meaning' : 'meanings'}</button>` : '') +
    more +
    (syn.length ? `<h2>Similar words</h2><div class="syn">${syn.slice(0, all ? 40 : 12).map(s => `<a href="${link(s.toLowerCase())}">${esc(s)}</a>`).join('')}</div>` : '') +
    '<div class="acts">' + (inLog
      ? `<button class="btn ${wk ? 'on' : ''}" data-act="wk" aria-pressed="${wk}">${wk ? 'In this week\u2019s words' : 'Add to this week'}</button><button class="btn quiet" data-act="del">Remove from my words</button>`
      : '<button class="btn" data-act="add">Add to my words</button>') + '</div>' +
    (e.web ? `<p class="src">From <a href="${esc(e.web)}" target="_blank" rel="noopener">Wiktionary</a>, CC BY-SA</p>` : credit);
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
const wordRow = (l, showBookName) => `<div class="row mine"><div class="wd"><a href="${link(l.w)}"><b>${esc(l.n)}</b><p>${esc(l.d)}</p>${showBookName && book(l.b) ? `<em>${esc(book(l.b).t)}</em>` : ''}</a>${showBookName ? noteBox(l.w) : ''}</div><small>${fmt(new Date(l.t), { day: 'numeric', month: 'short' })}</small><button class="swap" data-forget="${esc(l.w)}" aria-label="Remove ${esc(l.n)} from my words">${CROSS}</button></div>`;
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
  `<p class="src">Dog-ear version ${APP_VERSION}</p>`;
}
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5.5 5.5L20 6.5"/></svg>';
let weekOff = 0;  // 0 is this week, -1 last week
function showWeek() {
  const k = weekKey(weekOff), a = new Date(k + 'T00:00'), e = new Date(a), items = weekWords(k), done = items.filter(i => i.done).length;
  e.setDate(e.getDate() + 6);
  const first = Math.min(...db.log.map(l => l.t), ...Object.values(db.weeks).flatMap(w => w.items.map(i => i.done || i.a || Infinity)));
  const title = weekOff === 0 ? 'This week' : weekOff === -1 ? 'Last week' : `${fmt(a, { day: 'numeric', month: 'short' })} \u2013 ${fmt(e, { day: 'numeric', month: 'short' })}`;
  const name = w => (info(w) || { n: w }).n, days = new Map(), today = iso(new Date());
  for (const i of items) { const d = iso(new Date(i.t)); if (!days.has(d)) days.set(d, []); days.get(d).push(i); }
  main.innerHTML = `<div class="per" style="margin:0"><button data-week="-1" aria-label="Previous week" ${first >= +a ? 'disabled' : ''}>\u2190</button><span>${title}</span><button data-week="1" aria-label="Next week" ${weekOff >= 0 ? 'disabled' : ''}>\u2192</button></div>` +
    (items.length ? `<p class="big">${done}/${items.length}</p><p class="lab">used in everyday life</p>` : '') +
    [...days].map(([d, l]) => `<h2 class="day">${fmt(new Date(d + 'T12:00'), { weekday: 'long' })}<small>${d === today ? 'Today' : fmt(new Date(d + 'T12:00'), { day: 'numeric', month: 'short' })}</small></h2>` +
      l.map(i => `<div class="item ${i.done ? 'done' : ''}"><button class="tick" role="checkbox" aria-checked="${!!i.done}" aria-label="Used ${esc(name(i.w))}" data-tick="${esc(i.w)}">${CHECK}</button>` +
      `<div class="wd"><a href="${link(i.w)}"><b>${esc(name(i.w))}</b><p>${esc((info(i.w) || { d: '' }).d)}</p></a>${noteBox(i.w)}</div>` +
      `<button class="swap" data-drop="${esc(i.w)}" aria-label="Remove ${esc(name(i.w))} from this week">${CROSS}</button></div>`).join('')).join('') +
    (items.length ? '' : `<p class="note">${weekOff ? 'No words this week.' : 'No words yet this week. Every word you look up will appear here.'}</p>`);
}

/* ---------- actions ---------- */
const acts = {
  speak: () => speak(main._e.name),
  all: () => showWord(main._e.key, true),
  add() { record(main._e); showWord(main._e.key); toast('Added to your words'); },
  wk() {
    const k = weekKey(0), wk = thisWeek(), w = main._e.key;
    if (weekWords(k).some(x => x.w === w)) { leaveWeek(k, w); toast('Removed from this week'); }
    else {
      wk.hide = (wk.hide || []).filter(x => x !== w);
      if (!weekWords(k).some(x => x.w === w)) { wk.items = wk.items.filter(x => x.w !== w); wk.items.push({ w, done: 0, a: Date.now() }); }
      toast('Added to this week');
    }
    save(); showWord(w);
  },
  del() {
    if (forget(main._e.key, main._e.name)) showWord(main._e.key);
  },
  export() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(db)], { type: 'application/json' }));
    a.download = `dog-ear-backup-${iso(new Date())}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 6e4); toast('Backup saved to Downloads');
  },
  import() {
    const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json';
    f.onchange = async () => {
      try { restore(JSON.parse(await f.files[0].text())); showWords(); toast('Backup restored'); }
      catch { toast('That file is not a Dog-ear backup'); }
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
  if (!confirm(`Remove \u201c${name}\u201d from your words?${note(w) ? ' Its note will be deleted too.' : ''}`)) return false;
  delete db.notes[w];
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
    const mine = weekOf(k);
    if (Array.isArray(j.weeks[k].hide)) mine.hide = [...new Set([...(mine.hide || []), ...j.weeks[k].hide])];
    for (const i of j.weeks[k].items) {
      const m = mine.items.find(x => x.w === i.w);
      if (m) m.done ||= i.done; else if (i.done || i.a) mine.items.push(i);
    }
  }
  for (const w in j.notes || {}) if (typeof j.notes[w] === 'string' && !note(w)) db.notes[w] = j.notes[w];
  db.online = Object.assign({}, j.online, db.online);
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
    const wk = weekOf(weekKey(weekOff)); let i = wk.items.find(x => x.w === d.tick);
    if (!i) wk.items.push(i = { w: d.tick, done: 0 });
    i.done = i.done ? 0 : Date.now(); save(); showWeek();
    main.querySelector(`[data-tick="${CSS.escape(d.tick)}"]`)?.focus({ preventScroll: true });
  } else if (d.forget) { if (forget(d.forget, info(d.forget).n)) { if (document.body.classList.contains('books')) showBook(main._book); else { view.bar = -1; showWords(); } } }
  else if (d.read) { readBook(d.read); showBooks(); }
  else if (d.note) editNote(d.note, b.closest('.nb'));
  else if (d.noted) { editNote(); if (note(d.noted)) toast('Note saved'); }
  else if (d.week) { weekOff += +d.week; showWeek(); }
  else if (d.drop) { leaveWeek(weekKey(weekOff), d.drop); showWeek(); toast('Removed from this week. It\u2019s still in My words.'); }
});
main.addEventListener('submit', ev => {
  ev.preventDefault();
  const f = ev.target;
  const t = f.t.value.trim(), a = f.a.value.trim(); if (!t) return;
  if (f.dataset.id) { Object.assign(book(f.dataset.id), { t, a }); save(); showBook(f.dataset.id); }
  else { setBook(t, a); showBooks(); window.scrollTo(0, 0); }
});
// Notes save while you type, so nothing is lost if you leave the page.
main.addEventListener('input', e => {
  if (!e.target.matches('.nt')) return;
  const w = e.target.closest('.nb').dataset.w, t = e.target.value.trim(); if (t) db.notes[w] = t; else delete db.notes[w];
  save();
});
main.addEventListener('focusin', e => { if (e.target.matches('input,textarea')) document.body.classList.add('kb'); });
main.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement.matches('input,textarea')) document.body.classList.remove('kb'); }, 120));
$('#bks').addEventListener('mousedown', e => e.preventDefault());
$('#bks').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const x = $('#bks').scrollLeft;
  if (b.dataset.bk) readBook(b.dataset.bk); else elsewhere = !!db.book;
  showSwitch(); $('#bks').scrollLeft = x;
});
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
$('#nav').addEventListener('click', e => { const a = e.target.closest('a'); if (a && a.dataset.tab === 'week') weekOff = 0; if (a && a.getAttribute('href') === (location.hash || '#/')) route(); });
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
    const todo = [], total = 2 * DICT.files;
    for (const [dir, name] of [['dict/', 'enlighten-dict-2'], ['detail/', 'enlighten-detail-1']]) {
      const c = await caches.open(name), have = new Set((await c.keys()).map(r => new URL(r.url).pathname.split('/').pop()));
      for (let i = 0; i < DICT.files; i++) { const f = String(i).padStart(3, '0') + '.json'; if (!have.has(f)) todo.push([c, dir + f]); }
    }
    let left = todo.length; if (!left) return;
    const upd = () => { caching = Math.floor(100 * (total - left) / total); if (idleHome()) showHome(); };
    upd();
    await Promise.all([0, 1, 2, 3].map(async () => { while (todo.length) { const [c, u] = todo.shift(); await c.add(new Request(u, { cache: 'reload' })); left--; upd(); } }));
  } catch (e) { caching = -1; console.warn('offline copy incomplete', e); if (idleHome()) showHome(); }
});
