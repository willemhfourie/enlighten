"""Convert WordNet 3.1 dict files into small JSON shards.
Usage: python build_dict.py <wordnet dict dir> <output dir> <cmudict.dict>
Shard: {word: [display, [[pos, [[definition, [examples], [synonyms]], ...]], ...], pronunciation]}"""
import sys, re, json, os, glob, gzip
import respell
src, out = sys.argv[1:3]
CMU = respell.load(sys.argv[3])
POS = [('noun','n'),('verb','v'),('adj','a'),('adv','r')]
words = {}
clean = lambda w: re.sub(r'\((a|p|ip)\)$', '', w).replace('_', ' ')
for name, _ in POS:
    syn = {}
    for line in open(f'{src}/data.{name}', encoding='utf-8'):
        if line.startswith('  '): continue
        head, _, gloss = line.partition(' | ')
        f = head.split(); n = int(f[3], 16)
        lem = [clean(f[4+2*i]) for i in range(n)]
        gloss = gloss.strip()
        ex = [e.strip() for e in re.findall(r'"([^"]+)"', gloss)]
        d = re.split(r';\s*"|\s"(?=[A-Za-z])', gloss)[0].strip(' ;:')
        d = d.replace('`', '\u2018').replace("'", '\u2019')
        syn[f[0]] = (d, ex, lem)
    for line in open(f'{src}/index.{name}', encoding='utf-8'):
        if line.startswith('  '): continue
        f = line.split(); key = f[0].replace('_', ' '); n = int(f[2])
        senses, disp = [], key
        for o in f[-n:]:
            d, ex, lem = syn[o]
            for l in lem:
                if l.lower() == key: 
                    if not senses: disp = l
            stem = key[:max(3, len(key) - 2)]
            own = [x for x in ex if re.search(r'\b' + re.escape(stem), x.lower())]  # examples may illustrate a synonym instead
            senses.append([d, own[:2], [l for l in lem if l.lower() != key][:8]])
        if not key[0].isalpha(): continue
        e = words.setdefault(key, [disp, []])
        if disp == key: e[0] = key
        e[1].append([{'adj':'adjective','adv':'adverb'}.get(name, name), senses, int(f[-n-1])])
for e in words.values():  # most used part of speech first
    e[1] = [p[:2] for p in sorted(e[1], key=lambda p: (-p[2], -len(p[1])))]
def pre(w):
    c = w[1:2]; return w[0] + (c if 'a' <= c <= 'z' else 'a')
groups = {}
for w in sorted(words): groups.setdefault(pre(w), {})[w] = words[w]
for f in glob.glob(f'{out}/*.json'): os.remove(f)
manifest, cur, size, gz = {}, {}, 0, 0
i = 0
def flush():
    global cur, size, i, gz
    if not cur: return
    said = {w: e + [respell.say(CMU, w)] if respell.say(CMU, w) else e for w, e in cur.items()}
    b = json.dumps(said, ensure_ascii=False, separators=(',', ':')).encode()
    open(f'{out}/{i:03}.json', 'wb').write(b); gz += len(gzip.compress(b)); i += 1; cur = {}; size = 0
for p in sorted(groups):
    s = len(json.dumps(groups[p]))
    if size and size + s > 260000: flush()
    manifest[p] = i; cur.update(groups[p]); size += s
flush()
open(f'{out}/manifest.js', 'w').write('window.DICT=' + json.dumps({'count': len(words), 'files': i, 'map': manifest}, separators=(',', ':')) + ';')
print(len(words), 'words', i, 'files', gz//1024, 'KB gzipped', max(os.path.getsize(f) for f in glob.glob(f'{out}/*.json'))//1024, 'KB largest')
print(sum(1 for w in words if respell.say(CMU, w)), 'with pronunciation')
for w in 'epicure ephemeral lugubrious mendacious sanguine obdurate sycophant isinglass ennui quixotic melancholy iris idea carry very fire school vision anxiety bourgeois bon_vivant father hour strength'.split(): print(w, respell.say(CMU, w.replace('_', ' ')), end=' | ')
