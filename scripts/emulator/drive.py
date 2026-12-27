"""Installs the APK on a booted emulator and walks through the app.

Prints screenshots to the log as base64 lines (@@SHOT name data) and, for
every step, what has focus. Stream addresses are masked before printing.
"""
import base64, io, re, subprocess, sys, time
import xml.etree.ElementTree as ET
from PIL import Image

KIND, APK = sys.argv[1], sys.argv[2]
PKG = 'com.zovexapp'
T0 = time.time()


def sh(*a, raw=False, t=60):
    try:
        r = subprocess.run(['adb', *a], capture_output=True, timeout=t)
    except subprocess.TimeoutExpired:
        return b'' if raw else 'TIMEOUT'
    return r.stdout if raw else (r.stdout + r.stderr).decode('utf8', 'replace').strip()


def mask(s):
    return re.sub(r'(?:https?|rtsp)://[^\s"\']+', '<url>', s)


def say(*a):
    print(f'[{time.time() - T0:6.1f}]', *[mask(str(x)) for x in a], flush=True)


def shot(name):
    b = sh('exec-out', 'screencap', '-p', raw=True)
    try:
        im = Image.open(io.BytesIO(b)).convert('RGB')
    except Exception as e:
        return say('no shot', name, e)
    im.thumbnail((960, 960))
    o = io.BytesIO()
    im.save(o, 'JPEG', quality=55)
    print(f'@@SHOT {KIND}-{name} {base64.b64encode(o.getvalue()).decode()}', flush=True)


def tree():
    for _ in range(2):
        out = sh('exec-out', 'uiautomator', 'dump', '/dev/tty', t=25)
        i, j = out.find('<?xml'), out.rfind('</hierarchy>')
        if i >= 0 and j > 0:
            try:
                return ET.fromstring(out[i:j + 12])
            except ET.ParseError:
                pass
    return None


def label(n):
    t = [x.get('text') or x.get('content-desc') or '' for x in n.iter()]
    return ' / '.join(x for x in t if x)[:80]


def box(n):
    return [int(x) for x in re.findall(r'-?\d+', n.get('bounds', '')) or [0, 0, 0, 0]]


def focus(tag=''):
    r = tree()
    if r is None:
        return say(tag, 'focus ?')
    f = [n for n in r.iter('node') if n.get('focused') == 'true']
    say(tag, 'focus:', [(label(n), box(n)) for n in f] or 'NONE')


def texts(tag=''):
    r = tree()
    say(tag, 'texts:', [n.get('text') for n in r.iter('node') if n.get('text')][:70] if r is not None else '?')


def tap(txt, exact=False):
    r = tree()
    for n in (r.iter('node') if r is not None else []):
        t = n.get('text') or n.get('content-desc') or ''
        if (t == txt) if exact else (txt in t):
            x1, y1, x2, y2 = box(n)
            sh('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))
            say('tap', txt)
            return True
    say('tap: not found', txt)
    return False


KEYS = dict(up=19, down=20, left=21, right=22, ok=23, back=4, home=3, play=85)


def key(*ks, gap=0.7):
    for k in ks:
        sh('shell', 'input', 'keyevent', str(KEYS[k]))
        time.sleep(gap)


def alive():
    return sh('shell', 'pidof', PKG) or 'DEAD'


def crashes():
    out = sh('logcat', '-d', '-v', 'brief', t=30)
    keep = [l for l in out.splitlines() if re.search(
        r'FATAL EXCEPTION|AndroidRuntime|ReactNativeJS|ANR in|SoLoader|UnsatisfiedLink|ZvAuth|zvauth', l)]
    say('log lines', len(keep))
    for l in keep[-60:]:
        print('   ', mask(l)[:260], flush=True)


say('abis', sh('shell', 'getprop', 'ro.product.cpu.abilist'), '| size', sh('shell', 'wm', 'size'),
    sh('shell', 'wm', 'density'))
say('install', sh('install', '-g', APK, t=240)[-200:])
sh('logcat', '-c')
sh('shell', 'monkey', '-p', PKG, '-c',
   'android.intent.category.LEANBACK_LAUNCHER' if KIND == 'tv' else 'android.intent.category.LAUNCHER', '1')
for i, wait in enumerate((6, 10, 15, 20)):
    time.sleep(wait)
    say('process', alive())
    shot(f'start{i}')
texts('after start')
focus('after start')
crashes()
