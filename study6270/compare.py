"""Study CIV-6270: compares what two runs would have uploaded, with run IDs and clock times left out."""
import collections, gzip, json, os, re, sys
def load(d):
    out = collections.defaultdict(list); nobody = []
    p = f'{d}/manifest.tsv'
    if not os.path.exists(p): return out, nobody
    rows = [l.rstrip('\n').split('\t') for l in open(p)]
    ids = sorted({m.group(1) for _, k, _ in rows for m in [re.search(r'runs/([A-Za-z0-9_-]+)/', k)] if m}, key=len, reverse=True)
    def norm(t):
        for i in ids: t = t.replace(i, 'RUN')
        return re.sub(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z', 'TIME', t)
    for b, k, f in rows:
        if f == '-': nobody.append(norm(k)); continue
        raw = open(f'{d}/{f}', 'rb').read()
        if raw[:2] == b'\x1f\x8b': raw = gzip.decompress(raw)
        try: body = norm(raw.decode())
        except UnicodeDecodeError: body = raw
        out[(b, norm(k))].append(body)
    return out, nobody
label, a, b, ca, cb, slug = sys.argv[1:]
(x, xn), (y, yn) = load(a), load(b)
only = [k for k in set(x) ^ set(y)]
diff = [k for k in set(x) & set(y) if x[k] != y[k]]
A, B = json.load(open(ca)), json.load(open(cb))
keys = sorted(k for k in set(A) | set(B) if A.get(k) != B.get(k))
kind = lambda k: f"{k[0]}:{re.sub('RUN', '*', k[1])}"
print(f"RESULT {slug}: {label}: {len(x)} and {len(y)} files; different {len(diff)}, on one side only {len(only)}, size-only files {len(xn)}/{len(yn)}; settings that differ: {', '.join(keys) or 'none'}")
for k in (diff + only)[:8]: print('   differs:', kind(k).replace(json.load(open(ca))['slug'], '*'))
