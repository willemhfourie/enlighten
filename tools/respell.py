"""Turn CMU Pronouncing Dictionary phonemes into plain spellings, e.g. EH1 P IH0 K Y UH2 R -> EP-i-kyoor."""
CONS = {'CH': 'ch', 'DH': 'th', 'HH': 'h', 'JH': 'j', 'NG': 'ng', 'SH': 'sh', 'TH': 'th', 'ZH': 'zh'}
VOW = {'AA': 'ah', 'AE': 'a', 'AH': 'uh', 'AO': 'aw', 'AW': 'ow', 'AY': 'y', 'EH': 'e', 'ER': 'ur', 'EY': 'ay', 'IH': 'i', 'IY': 'ee', 'OW': 'oh', 'OY': 'oy', 'UH': 'oo', 'UW': 'oo'}
SHORT = {'AA', 'AE', 'AH', 'EH', 'IH', 'UH'}
ONSET = {tuple(x.split()) for x in ('P L,P R,P Y,B L,B R,B Y,T R,T W,D R,D W,K L,K R,K W,K Y,G L,G R,G W,G Y,F L,F R,F Y,V Y,TH R,TH W,SH R,S P,S T,S K,S F,S M,S N,S L,S W,HH Y,M Y,N Y,'
    'S P L,S P R,S P Y,S T R,S K R,S K W,S K Y').split(',')}
def ok(c): return len(c) == 0 or (len(c) == 1 and c[0] != 'NG') or tuple(c) in ONSET
def respell(ph):
    v = [i for i, p in enumerate(ph) if p[-1].isdigit()]
    if not v: return ''
    syl, start = [], 0
    for n, i in enumerate(v):
        if n + 1 == len(v): end = len(ph)
        else:
            mid = ph[i + 1:v[n + 1]]; k = 0
            while not ok(mid[k:]): k += 1
            # a stressed short vowel keeps a consonant: EP-i, not E-pi
            if k == 0 and mid and ph[i][:-1] in SHORT and ph[i][-1] == '1': k = 1
            if k == 0 and len(mid) == 1 and mid[0] == 'R' and ph[i][:-1] in ('AA', 'AO', 'EH', 'IH', 'UH'): k = 1
            end = i + 1 + k
        syl.append(ph[start:end]); start = end
    out = []
    for s in syl:
        t = ''
        for j, p in enumerate(s):
            if not p[-1].isdigit(): t += CONS.get(p, p.lower()); continue
            b, r = p[:-1], j + 1 < len(s) and s[j + 1] == 'R'
            if b == 'AA' and r: t += 'a'
            elif b == 'AO' and r: t += 'o'
            elif b == 'EH' and r: t += 'ai'
            elif b == 'IH' and r: t += 'ee'
            elif b == 'EH' and j + 1 == len(s): t += 'eh'
            elif b == 'AE' and j + 1 == len(s): t += 'a'
            elif b == 'AY' and j == 0: t += 'eye'
            elif b == 'AY' and j + 1 < len(s): t += 'y'
            else: t += VOW[b]
        out.append(t.upper() if len(syl) > 1 and any(p[-1] == '1' for p in s) else t)
    return '-'.join(out)
def load(path):
    d = {}
    for line in open(path, encoding='utf-8'):
        w, *ph = line.split('#')[0].split()
        if '(' not in w and w not in d: d[w] = respell(ph)
    return d
def say(d, w):
    if w in d: return d[w]
    parts = w.replace('-', ' ').split()
    return ' '.join(d[p] for p in parts) if len(parts) > 1 and all(p in d for p in parts) else ''
