"""Fetch fonts and make the icons. Usage: python setup_assets.py <scratch dir>"""
import sys, os, re, subprocess, urllib.request
from PIL import Image
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); tmp = os.path.abspath(sys.argv[1])
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'}
get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers=UA)).read()
def put(p, b): open(os.path.join(root, p), 'wb').write(b); print(p, len(b))
def font(fam, out): put(out, get(re.findall(r'url\((https://[^)]+)\)', get(f'https://fonts.googleapis.com/css2?family={fam}').decode())[-1]))
font('Archivo:wdth,wght@62..125,100..900', 'fonts/archivo.woff2')
font('Instrument+Serif:ital@1', 'fonts/instrument-italic.woff2')
# The Dog-ear wordmark: only the letters it needs
font('Anton&text=Dog', 'fonts/dog.woff2')
font('Roboto+Serif:opsz,wght@144,100&text=-ear', 'fonts/ear.woff2')
for n in ('archivo', 'instrumentserif', 'anton', 'robotoserif'):
    put(f'fonts/OFL-{n}.txt', get(f'https://raw.githubusercontent.com/google/fonts/main/ofl/{n}/OFL.txt'))
shot = os.path.join(tmp, 'icon.png')
subprocess.run([r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', '--headless=new', '--disable-gpu', '--allow-file-access-from-files',
    f'--user-data-dir={tmp}\\edge', '--window-size=1024,1200', '--hide-scrollbars', '--virtual-time-budget=3000', f'--screenshot={shot}',
    'file:///' + root.replace('\\', '/') + '/tools/icon.html'], capture_output=True, timeout=90)
im = Image.open(shot).convert('RGB').crop((0, 0, 1024, 1024))
im.resize((512, 512), Image.LANCZOS).save(os.path.join(root, 'icons/maskable-512.png'))
c = im.crop((92, 92, 932, 932))
for s in (192, 512): c.resize((s, s), Image.LANCZOS).save(os.path.join(root, f'icons/icon-{s}.png'))
