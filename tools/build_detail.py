"""Build detail/NNN.json: how a word is used, its origin, sentences and pronunciation.
Usage: python build_detail.py <dict dir> <out dir> <wiktionary jsonl.gz from kaikki.org> <tatoeba eng_sentences.tsv.bz2>
Files follow the same numbering as dict/. Entry keys (all optional):
  y pronunciation (only where dict/ has none)   d plainer explanations [[pos, [text, ...]], ...]
  l labels such as formal or dated              f word forms [[label, form], ...]
  o origin    n opposites
  x sentences [[text, source]]: source is a Tatoeba number, "" (Wiktionary example) or "Author, Title, year"."""
import sys, re, json, gzip, bz2, glob, os
from collections import defaultdict
import respell

ddir, out, wikt, tato = sys.argv[1:5]
D, FILE = {}, {}
for p in sorted(glob.glob(ddir + '/[0-9]*.json')):
    for k, v in json.load(open(p, encoding='utf-8')).items(): D[k] = v; FILE[k] = os.path.basename(p)
SHOWN = {k: {x for p in v[1] for s in p[1] for x in s[1]} for k, v in D.items()}
POS = {'noun': 'noun', 'name': 'noun', 'verb': 'verb', 'adj': 'adjective', 'adv': 'adverb'}
LABELS = ['formal', 'informal', 'literary', 'poetic', 'archaic', 'dated', 'slang', 'colloquial', 'humorous', 'derogatory', 'offensive', 'euphemistic', 'historical', 'rare', 'obsolete']
BAD = re.compile(r"\b(fuck\w*|shit\w*|cunt\w*|rap(e|ed|es|ist|ing)|suicid\w*|nazis?|hitler|whor\w*|sluts?|nigg\w*|fag\w*|porn\w*|penis\w*|vagina\w*|masturbat\w*|kill(ed|ing)? (yourself|himself|herself|myself)|sex\w*|jews?|bitch\w*|genocid\w*|holocaust|negro\w*|darkies|squaw\w*|murder\w*|tortur\w*|molest\w*|orgasm\w*|retard\w*)\b", re.I)

# ---------- pronunciation from IPA ----------
IPA = [('t͡ʃ', 'CH'), ('d͡ʒ', 'JH'), ('tʃ', 'CH'), ('dʒ', 'JH'), ('aɪ', 'AY'), ('aʊ', 'AW'), ('eɪ', 'EY'), ('ɔɪ', 'OY'), ('oʊ', 'OW'), ('əʊ', 'OW'),
       ('ɪə', 'IH R'), ('ɛə', 'EH R'), ('eə', 'EH R'), ('ʊə', 'UH R'), ('l̩', 'AH L'), ('n̩', 'AH N'), ('m̩', 'AH M'), ('ɜɹ', 'ER'), ('ɝ', 'ER'), ('ɚ', 'ER'), ('ɜ', 'ER'),
       ('θ', 'TH'), ('ð', 'DH'), ('ʃ', 'SH'), ('ʒ', 'ZH'), ('ŋ', 'NG'), ('ɹ', 'R'), ('r', 'R'), ('ɾ', 'T'), ('j', 'Y'), ('h', 'HH'), ('ɡ', 'G'), ('g', 'G'), ('x', 'K'), ('ʍ', 'W'), ('ɫ', 'L'),
       ('i', 'IY'), ('u', 'UW'), ('ɑ', 'AA'), ('ɒ', 'AA'), ('ɔ', 'AO'), ('æ', 'AE'), ('a', 'AE'), ('ɛ', 'EH'), ('e', 'EH'), ('ɪ', 'IH'), ('ᵻ', 'IH'), ('ʊ', 'UH'), ('ʌ', 'AH'), ('ə', 'AH'), ('ɐ', 'AH'), ('o', 'OW')]
IPA += [(c, c.upper()) for c in 'bdfklmnpstvwz']
VOWELS = {'AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW'}
def from_ipa(s):
    s = re.sub(r'[/\[\]()ː.‿ ˌ\u0329\u032f]', lambda m: m.group() if m.group() == '\u0329' else '', s.strip()).replace("'", 'ˈ')
    ph, stress, i = [], False, 0
    while i < len(s):
        if s[i] == 'ˈ': stress = True; i += 1; continue
        for a, b in IPA:
            if s.startswith(a, i): break
        else: return ''
        for p in b.split():
            if p in VOWELS: ph.append(p + ('1' if stress else '0')); stress = False
            else: ph.append(p)
        i += len(a)
    merged = []
    for j, p in enumerate(ph):  # schwa + r is one sound
        if p == 'R' and merged and merged[-1][:2] == 'AH' and (j + 1 == len(ph) or not ph[j + 1][-1].isdigit()): merged[-1] = 'ER' + merged[-1][-1]
        else: merged.append(p)
    v = [p for p in merged if p[-1].isdigit()]
    if not v or (len(v) > 1 and not any(p[-1] == '1' for p in v)): return ''
    return respell.respell(merged)

def pick_ipa(e):
    best = None
    for s in e.get('sounds', []):
        t = s.get('ipa', '')
        if not t.startswith('/') or '-' in t or '…' in t: continue
        rank = 0 if {'US', 'General-American'} & set(s.get('tags', [])) else 1
        if best is None or rank < best[0]:
            r = from_ipa(t.split('/')[1])
            if r: best = (rank, r)
    return best[1] if best else ''

# ---------- text helpers ----------
def tidy(t): return re.sub(r'\s+', ' ', t.replace('\n', ' ')).strip()
def origin(t):
    t = max(re.split(r'\n+', t), key=lambda x: (bool(re.match(r'(From|Borrowed|Inherited|Learned|Coined|Blend|Back-formation|First|The |A |Derived|Origin|Probably|Perhaps|Unknown|Named|Via|Middle|Late|Early|\d)', x)), len(x)))
    t = tidy(re.sub(r'\[[^\]]*\]', '', t))
    # Greek, Hebrew and other scripts: keep only the Latin-letter version that follows in brackets
    t = re.sub(r'[*]?[\u0370-\u1dff\u1f00-\u1fff\u2c00-\ud7ff][^\x00-\x7f\u00c0-\u024f“”‘’]*(?:[ ,/-]+[\u0370-\u1dff\u1f00-\u1fff]+)*\s*\(([^,()“]+)(?:, ([^()]*“[^”]*”[^()]*))?\)', lambda m: m[1] + (f' ({m[2]})' if m[2] else ''), t)
    t = re.split(r'[.;,]\s+(?=(?:Cognate|Cognates|Compare|Doublet|Related to|More at|Displaced|cognate|compare|doublet|akin|equivalent to|By surface analysis|See also|Piecewise)\b)', t)[0].rstrip(' ,;')
    if re.search(r'[\u0370-\u1dff\u1f00-\u1fff\u2c00-\ud7ff]', t): t = re.sub(r'\s*[\u0370-\u1dff\u1f00-\u1fff\u2c00-\ud7ff]\S*', '', t)
    if len(t) < 12: return ''
    if len(t) < 12 or t.startswith('Etymology tree') or re.search(r'see (there|above|below)|Etymology \d|please|rfe', t, re.I): return ''
    if len(t) > 260:
        c = [m.end() for m in re.finditer(r'(?<=[a-z)”"])\.(?= [A-Z])', t[:260])]
        if c and c[-1] > 60: t = t[:c[-1]]
        else:
            k = max(t.rfind(', from', 0, 250), t.rfind('; ', 0, 250), t.rfind(', ultimately', 0, 250))
            t = t[:k if k > 60 else t.rfind(' ', 0, 250)].rstrip(' ,;') + '.'
    if t.count('(') > t.count(')'): t = t[:t.rfind('(')].rstrip(' ,;.') + '.'
    t = re.sub(r'[,; ]*(\b(from|of|and|or|the|a|ultimately|with|past participle\s\w+))?[,; ]*\.$', '.', t)
    if len(t) < 12: return ''
    return t if t[-1] in '.!?)”"' else t + '.'

def rx(forms): return re.compile(r"(?<![\w-])(" + '|'.join(sorted(map(re.escape, forms), key=len, reverse=True)) + r")(?![\w-])", re.I)

def trim(text, r, limit=230):
    """The sentence of a quotation that holds the word, shortened if needed."""
    text = tidy(text)
    if re.search(r'ſ|\bvv|\[|\]|…|\.\.\.', text): text = re.sub(r'\s*\[(…|\.\.\.)?\]\s*|…', ' … ', text)
    if 'ſ' in text or '[' in text: return ''
    for s in re.split(r'(?<=[.!?])["”’\']?\s+(?=["“‘\']?[A-Z])| … ', text):
        s = s.strip(' —-;,'); m = r.search(s)
        if not m: continue
        if len(s) < 35: return ''
        if len(s) <= limit: return s
        a, b = max(0, m.start() - 110), min(len(s), m.end() + 100)
        if a: k = max(s.find(', ', a, m.start()), s.find('; ', a, m.start())); a = k + 2 if k > 0 else s.find(' ', a) + 1
        if b < len(s): k = max(s.rfind(',', m.end(), b), s.rfind(';', m.end(), b)); b = k if k > 0 else s.rfind(' ', 0, b)
        c = s[a:b].strip()
        return ('… ' if a else '') + c + (' …' if b < len(s) else '') if len(c) > 35 and r.search(c) else ''
    return ''

def source(ref):
    """'Author, Title, year' for older books only (1780 to 1925)."""
    m = re.match(r'\s*\[?(?:c\.|circa|a\.)?\s*(\d{4})', ref)
    if not m or not 1780 <= int(m[1]) <= 1925: return ''
    head = ref.split(', ', 2)
    if len(head) < 3: return ''
    a = head[1]; p = re.search(r'\[(?:pseudonym;|i\.e\.,?)\s*([^\]]+)\]', ref[:160])
    if p: a = p[1]
    a = re.sub(r'\[|\]|\(.*?\)', '', a).strip()
    if not re.match(r"^[A-Z][\w.'’-]*( [\w.'’-]+){1,4}$", a): return ''
    rest = re.sub(r'\[(?:pseudonym|i\.e\.)[^\]]*\]', '', ref[len(head[0]) + len(head[1]) + 4:])
    t = re.search(r'(?:^|, )(?:in )(?:[^,]{0,40}editors?, )?([A-Z][^,\[\]:;…“”(]{2,60})', rest)
    title = t[1] if t else rest.split(',')[0]
    title = re.sub(r'\s*(\[|…).*', '', title).strip(' .:')
    if re.match(r'(Lady|Sir|Mrs?|Dr|Rev|Miss)\b|[A-Z][a-z]+ [A-Z]\. [A-Z][a-z]+$|[A-Z][a-z]+ [A-Z][a-z]+ [A-Z][a-z]+$(?<!s)', title) and not re.search(r'\b(The|Of|And|In)\b', title) or re.search(r'chapter|volume|part |book |canto|act |scene|letter|page|stanza|lines?|editor|London|New York|\d|“', title, re.I) or not 3 <= len(title) <= 60 or not title[0].isupper(): title = ''
    return ', '.join(x for x in (a, title, m[1]) if x)

# ---------- Wiktionary ----------
R = defaultdict(lambda: {'y': '', 'd': {}, 'l': {}, 'f': [], 'o': '', 'n': [], 'ex': [], 'q': [], 'forms': set()})
FORM = [('plural', {'plural'}), ('he/she', {'present', 'singular', 'third-person'}), ('-ing form', {'participle', 'present'}), ('past', {'past'}), ('past', {'participle', 'past'}), ('more', {'comparative'}), ('most', {'superlative'})]
seen = 0
for line in gzip.open(wikt, 'rt', encoding='utf-8'):
    e = json.loads(line); w = e.get('word', ''); k = w.lower()
    if k not in D or D[k][0] != w or e.get('pos') not in POS: continue
    pos = POS[e['pos']]; have = [p[0] for p in D[k][1]]
    if pos not in have: continue
    seen += 1; r = R[k]; forms = {k}
    if not r['y'] and len(D[k]) < 3: r['y'] = pick_ipa(e)
    for f in e.get('forms', []):
        t, fm = set(f.get('tags', [])), f.get('form', '')
        if not re.match(r"^[A-Za-z][A-Za-z' -]{1,40}$", fm) or t & {'obsolete', 'archaic', 'dialectal', 'nonstandard', 'rare', 'alternative', 'table-tags', 'inflection-template', 'dated', 'misspelling', 'informal'}: continue
        for lab, need in FORM:
            if t == need:
                if ' ' not in fm or ' ' in k: forms.add(fm.lower())
                if [lab, fm] not in r['f'] and pos == have[0]: r['f'].append([lab, fm])
                break
    r['forms'] |= forms; m = rx(forms)
    if not r['o'] or pos == have[0] and not r.get('main'):
        o = origin(e.get('etymology_text', '')) if e.get('etymology_text') else ''
        if o: r['o'] = o; r['main'] = pos == have[0]
    senses = [s for s in e.get('senses', []) if s.get('glosses') and not s.get('form_of') and not s.get('alt_of') and 'no-gloss' not in s.get('tags', [])]
    live = [s for s in senses if not {'obsolete', 'archaic'} & set(s.get('tags', []))] or senses
    for s in live[:3]:
        g = tidy(s['glosses'][-1])
        if 12 < len(g) <= 200 and not re.search(r'\bSynonym of|\bAlternative|Used other than|\{\{|[Ii]nitialism|Abbreviation', g):
            L = r['d'].setdefault(pos, [])
            if g not in L and len(L) < 2: L.append(g[0].lower() + g[1:] if g[1:2].islower() or g.startswith('A ') else g)
    if live:
        c = [t for t in LABELS if sum(t in s.get('tags', []) for s in live[:3]) * 2 > min(3, len(live))]
        if c: r['l'].setdefault(pos, c[:3])
    for s in live[:6]:
        for a in s.get('antonyms', []):
            x = a.get('word', '')
            if x and not a.get('source') and x not in r['n'] and len(x) < 25 and len(r['n']) < 5: r['n'].append(x)
        for x in s.get('examples', []):
            t = x.get('text', '')
            if x.get('ref'):
                src = source(x['ref'])
                if src and len(r['q']) < 8:
                    q = trim(t, m)
                    if q: r['q'].append((abs(len(q) - 120), q, src))
            elif x.get('type') == 'example' and len(r['ex']) < 6:
                t = tidy(t)
                if 12 <= len(t) <= 170 and m.search(t) and ('.' in t or len(t) > 24) and (BAD.search(k) or not BAD.search(t)): r['ex'].append(t)
print('wiktionary entries used', seen, flush=True)

# ---------- everyday sentences ----------
owner = {}
for k in D:
    if ' ' in k or D[k][0] != k: continue
    owner.setdefault(k, k)
for k, r in R.items():
    if ' ' in k or D[k][0] != k: continue
    for f in r['forms']: owner.setdefault(f, k)
T = defaultdict(list); count = defaultdict(int)
for line in bz2.open(tato, 'rt', encoding='utf-8'):
    i, _, t = line.rstrip('\n').split('\t', 2)
    if not 28 <= len(t) <= 130 or not t[0].isupper() or t[-1] not in '.!?' or BAD.search(t): continue
    toks = re.findall(r"[A-Za-z][A-Za-z'-]*", t)
    if len(toks) < 5: continue
    names = sum(x in ('Tom', 'Mary', 'Boston', 'John', 'Sami', 'Ziri', 'Yanni', 'Layla', 'Skura', 'Mennad') for x in toks)
    score = abs(len(t) - 68) + 45 * names + (15 if t.count('"') else 0)
    for j, x in enumerate(toks):
        if x[0].isupper() and j: continue
        k = owner.get(x.lower())
        if not k: continue
        L = T[k]
        if len(L) < 3: L.append((score, t, int(i))); L.sort()
        elif score < L[-1][0] and all(t != y[1] for y in L): L[-1] = (score, t, int(i)); L.sort()

# ---------- write ----------
files = defaultdict(dict); n = defaultdict(int)
for k in D:
    r = R.get(k); ex = []
    if r:
        ex = [[t, ''] for t in r['ex'] if t not in SHOWN[k]][:2]
    for s, t, i in T.get(k, []):
        if len(ex) < 3 and t not in SHOWN[k] and all(t != y[0] for y in ex): ex.append([t, i])
    if r:
        quotes, by = [], set()
        for _, t, src in sorted(r['q']):
            if src.split(',')[0] not in by and len(quotes) < 2 and not BAD.search(t): by.add(src.split(',')[0]); quotes.append([t, src])
        ex += quotes
    o = {}
    if r:
        if r['y']: o['y'] = r['y']
        if r['d']: o['d'] = [[p, r['d'][p]] for p in (x[0] for x in D[k][1]) if p in r['d']]
        if r['l']: o['l'] = [[p, r['l'][p]] for p in (x[0] for x in D[k][1]) if p in r['l']]
        if r['f']: o['f'] = r['f'][:5]
        if r['o']: o['o'] = r['o']
        if r['n']: o['n'] = r['n']
    if ex: o['x'] = ex
    if o:
        files[FILE[k]][k] = o
        for c in o: n[c] += 1
        if ex and any(isinstance(x[1], str) and x[1] for x in ex): n['book quotes'] += 1
os.makedirs(out, exist_ok=True); gz = 0
for p in sorted({*FILE.values()}):
    b = json.dumps(files[p], ensure_ascii=False, separators=(',', ':')).encode(); gz += len(gzip.compress(b)); open(f'{out}/{p}', 'wb').write(b)
single = [k for k in D if ' ' not in k]
print(dict(n)); print('files', len({*FILE.values()}), 'KB gzipped', gz // 1024)
print('single words', len(single), 'with sentences', sum('x' in files[FILE[k]].get(k, {}) for k in single), 'with pronunciation', sum(len(D[k]) > 2 or 'y' in files[FILE[k]].get(k, {}) for k in single))
for k in 'epicure obdurate sycophant perfidious isinglass lugubrious ephemeral obfuscate languid taciturn quixotic sanguine run'.split():
    print('\n' + k, json.dumps(files[FILE[k]].get(k), ensure_ascii=False)[:1500])
