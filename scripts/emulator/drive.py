"""Installs the APK on a booted emulator and walks through the app.

Prints screenshots to the log as base64 lines (@@SHOT name data) and, for
every step, what has focus. Stream addresses are masked before printing.
"""
import base64, io, re, subprocess, sys, time
import xml.etree.ElementTree as ET
from PIL import Image

KIND, APK, ROUTE = sys.argv[1], sys.argv[2], sys.argv[3]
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
    print(f'@@SHOT {KIND}-{ROUTE}-{name} {base64.b64encode(o.getvalue()).decode()}', flush=True)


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
    inside()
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


class LeftApp(Exception):
    pass


def inside():
    """Never press keys or tap in another app (a sign-in page, for example)."""
    w = sh('shell', 'dumpsys window | grep -E "mCurrentFocus|mFocusedApp"')
    if PKG not in w:
        raise LeftApp(w[-300:])


def key(*ks, gap=0.7):
    for k in ks:
        inside()
        sh('shell', 'input', 'keyevent', str(KEYS[k]))
        time.sleep(gap)


def alive():
    return sh('shell', 'pidof', PKG) or 'DEAD'


def crashes():
    out = sh('logcat', '-d', '-v', 'brief', t=30)
    keep = [l for l in out.splitlines() if re.search(
        r'FATAL EXCEPTION|AndroidRuntime|ReactNativeJS|ANR in|ZvAuth|Fatal signal|GoogleSignIn|com\.zovexapp.*Exception', l)]
    keep = [l for l in keep if not re.search(r'AndroidRuntime\(\s*\d+\): (>>>|Using default|Leaving|Calling|Shutting|VM exit)|KeysetManager', l)]
    say('log lines', len(keep))
    for l in keep[-60:]:
        print('   ', mask(l)[:260], flush=True)


say('abis', sh('shell', 'getprop', 'ro.product.cpu.abilist'), '| size', sh('shell', 'wm', 'size'),
    sh('shell', 'wm', 'density'))
# 32-bit: the emulator's ARM translator dies (SIGILL) on the 64-bit JS engine.
got = sh('install', '-g', '--abi', 'armeabi-v7a', APK, t=240)
say('install', got.replace('\n', ' ')[-300:])
say('version', sh('shell', f'dumpsys package {PKG} | grep -m2 version'))
if PKG not in sh('shell', 'pm', 'list', 'packages', PKG):
    sys.exit('the app was not installed')
sh('logcat', '-c')
sh('shell', 'monkey', '-p', PKG, '-c',
   'android.intent.category.LEANBACK_LAUNCHER' if KIND == 'tv' else 'android.intent.category.LAUNCHER', '1')
time.sleep(35)
say('process', alive())
shot('00-start')


def walk(name, *ks, gap=0.7):
    """Remote presses with the focused item logged after each one."""
    for k in ks:
        key(k, gap=gap)
        focus(f'{name} {k}')


def find(txt, *ks, limit=12):
    """Presses the given keys in turn until the focused item contains txt."""
    for i in range(limit):
        r = tree()
        f = [label(n) for n in (r.iter('node') if r is not None else []) if n.get('focused') == 'true']
        if any(txt in x for x in f):
            say('found', txt, 'after', i, 'presses')
            return True
        key(ks[i % len(ks)], gap=0.5)
    say('NOT FOUND with the remote:', txt)
    return False


def swipe(x1, y1, x2, y2, ms=350, gap=2):
    inside()
    sh('shell', 'input', 'swipe', *map(str, (x1, y1, x2, y2, ms)))
    time.sleep(gap)


def watch(name, *waits):
    for i, w in enumerate(waits):
        time.sleep(w)
        shot(f'{name}{i}')


def bars(tag):
    """What the system thinks about the navigation bar."""
    w = sh('shell', 'dumpsys window windows | grep -A45 "Window{.*com.zovexapp" | '
                    'grep -iE "behavior|sysui=|pfl=|fitTypes|hasSurface" | head -8')
    c = sh('shell', 'dumpsys input | grep -iE "nav_input_consumer" | head -2')
    say(tag, '| bars:', re.sub(r'\s+', ' ', w)[:500], '| consumer:', c[:160] or 'none')


def donation():
    """The donation window covers the first title; continue past it."""
    r = tree()
    if r is None or not any(n.get('text') == 'המשך לצפייה' for n in r.iter('node')):
        return False
    say('donation window; focus is on', [label(n) for n in r.iter('node') if n.get('focused') == 'true'])
    if KIND == 'tv':
        find('המשך לצפייה', 'down', 'down', 'up', limit=6)
        key('ok', gap=6)
    else:
        tap('המשך לצפייה')
        time.sleep(6)
    return True


def skip():
    if KIND == 'tv':
        walk('sign-in', 'down')
        key('ok', gap=2)
    else:
        bars('before the first tap')
        # How many taps it takes is itself a result: it must be one.
        for i in range(1, 5):
            if not tap('המשך ללא כניסה'):
                break
            time.sleep(3)
            bars(f'after tap {i}')
        shot('00-after-taps')
    watch('01-home', 4, 20)
    texts('home')


def tv_home():
    focus('home')
    walk('home', 'down', 'right', 'right', 'right', 'down', 'down', 'left', 'left')
    shot('02-rows')
    walk('up', 'up', 'up', 'up', 'up')
    shot('03-top')
    walk('top', 'right', 'right', 'right', 'left', 'left', 'left', 'left', 'left')
    shot('04-top-left')
    key('back', gap=2)
    shot('05-menu')
    focus('menu')
    walk('menu', 'down', 'down', 'down')
    key('ok', gap=5)
    shot('06-category')
    texts('category')
    focus('category')
    walk('category', 'right', 'down', 'down')
    shot('07-category-grid')


def tv_movie():
    walk('to card', 'down', 'down')
    key('ok', gap=7)
    donation()
    shot('02-details')
    texts('details')
    focus('details')
    walk('details', 'down', 'down', 'down', 'up', 'up', 'up')
    shot('03-details-moved')
    if not find('הפעל', 'up', 'left', 'right', 'down'):
        find('צפ', 'up', 'left', 'right', 'down')
    key('ok', gap=6)
    donation()
    watch('04-player', 6, 10, 15)
    texts('player')
    focus('player, controls hidden')
    # The controls hide after 4 s. Arrows and OK must bring them back.
    key('right', gap=0.8)
    shot('05-after-arrow')
    focus('after an arrow')
    time.sleep(6)
    key('ok', gap=0.8)
    shot('05-after-ok')
    focus('after OK')
    for k in ('right', 'right', 'ok', 'left', 'left', 'ok'):
        key(k)
    shot('06-controls-moved')
    texts('controls')
    tv_speed()
    key('back', gap=3)
    shot('07-back')
    focus('after player')
    key('back', gap=3)
    shot('08-back')
    focus('after details')


def tv_live():
    key('back', gap=2)
    find('שידור', 'down', limit=25)
    shot('02-menu')
    key('ok', gap=8)
    shot('03-live')
    texts('live')
    focus('live')
    walk('live', 'right', 'down')
    key('ok', gap=6)
    shot('04-channel')
    texts('channel')
    focus('channel')
    donation()
    texts('channel open')
    focus('channel open')
    key('ok', gap=2)
    watch('05-playing', 10, 30, 40)
    key('right', gap=0.8)
    shot('05-after-arrow')
    key('back', gap=3)
    shot('06-back')
    focus('after live')


def frames(tag):
    """How many new video frames reached the screen, and the sound state."""
    names = [l.strip() for l in sh('shell', 'dumpsys SurfaceFlinger --list').splitlines()
             if 'SurfaceView' in l and PKG in l]
    out = []
    for n in names:
        rows = sh('shell', f"dumpsys SurfaceFlinger --latency '{n}'").splitlines()[1:]
        t = [int(r.split()[1]) for r in rows if len(r.split()) == 3 and 0 < int(r.split()[1]) < 2 ** 62]
        if t:
            out.append((n[-28:], len(t), 'last', round(max(t) / 1e9, 1), 'span', round((max(t) - min(t)) / 1e9, 1)))
    up = sh('shell', 'cat /proc/uptime').split()[0]
    snd = sh('shell', f'dumpsys media_session | grep -E "state=PlaybackState" | head -2')
    say(tag, 'uptime', up, '| frames', out or names or 'no video surface', '|', re.sub(r'\s+', ' ', snd)[:200])


def decoders(tag):
    out = sh('logcat', '-d', '-v', 'time', t=30).splitlines()
    keep = [l for l in out if re.search(r'Created component|ExoPlayerImpl|C2SoftAvc|SoftAvc|CodecException|Exo.*(rror|xception)|MediaCodecRenderer|signalError', l)]
    say(tag, 'decoders\n' + '\n'.join('    ' + l[:150] for l in keep[-14:]))


def channel(i, name):
    """Opens the focused channel and watches whether the picture moves."""
    if KIND == 'tv':
        key('ok', gap=6)
        donation()
    sh('logcat', '-c')
    if KIND == 'tv':
        key('ok', gap=12)
    elif not tap('צפה בשידור החי'):
        return
    for k in range(7):
        frames(f'{name} {k}')
        if k in (0, 3, 6):
            shot(f'05-ch{i}-{k}')
        time.sleep(7)
    decoders(name)


def tv_channel():
    """Three channels: does the picture really move?"""
    walk('to live', 'down')
    for i, (name, way) in enumerate((('HOT cinema', 'left'), ('ערוץ 16', 'left'), ('ספורט 5', 'right'))):
        if not find(name, way, limit=8):
            continue
        channel(i, name)
        key('right', gap=0.5)
        shot(f'06-ch{i}-arrow')
        for _ in range(3):
            key('back', gap=3)
            r = tree()
            if r is not None and any('חיפוש' in label(n) for n in r.iter('node')):
                break
        focus('back')


def phone_channel():
    tap('המשך ללא כניסה')
    time.sleep(25)
    for i, name in enumerate(('HOT cinema', 'ערוץ ההומור')):
        if not tap(name):
            swipe(540, 1900, 540, 1500)
            if not tap(name):
                continue
        time.sleep(6)
        donation()
        channel(i, name)
        for _ in range(3):
            sh('shell', 'input', 'keyevent', '4')
            time.sleep(3)
            r = tree()
            if r is not None and any((n.get('text') or '') == 'קטגוריות' or 'קטגוריות' in (n.get('text') or '') for n in r.iter('node')):
                break


def tv_settings():
    find('חיפוש', 'up', limit=5)
    for name in ('הגדרות', 'תמיכה'):
        if find(name, 'right', 'right', 'right', 'left', 'left', 'left', limit=7):
            key('ok', gap=6)
            shot(f'02-{len(name)}')
            texts(name)
            focus(name)
            walk(name, 'down', 'down', 'down', 'down')
            shot(f'03-{len(name)}-moved')
            key('back', gap=3)
            focus('back')
            find('חיפוש', 'up', limit=5)


def tv_search():
    walk('up', 'up', 'up', 'up', 'up')
    if find('חיפוש', 'right', 'right', 'left', 'left', 'left', limit=8):
        key('ok', gap=3)
        shot('02-search')
        focus('search')
        inside()
        sh('shell', 'input', 'text', 'avatar')
        time.sleep(4)
        shot('03-typed')
        texts('typed')
        key('back', gap=2)
        shot('04-results')
        focus('results')
        walk('results', 'down', 'right')
        key('back', gap=2)
    key('back', gap=2)
    find('חיפוש', 'up', limit=12)
    if find('הגדרות', 'right', limit=4):
        shot('05-menu')
        key('ok', gap=4)
        shot('06-settings')
        texts('settings')
        focus('settings')
        walk('settings', 'down', 'down', 'down')
        shot('07-settings-moved')
    walk('settings', 'down', 'down', 'down', 'down', 'down', 'down')
    shot('07-settings-down')
    key('back', gap=2)
    shot('08-back')
    focus('back')


def phone_home():
    for i in range(4):
        swipe(540, 1700, 540, 600)
        shot(f'02-scroll{i}')
    texts('scrolled')
    for i in range(6):
        swipe(540, 600, 540, 1800, 200, 0.5)
    for i in range(2):
        swipe(900, 1300, 150, 1300)
        shot(f'03-side{i}')
        texts(f'side{i}')


def phone_play(tag):
    """From a details page: play, watch, show the controls, use them, go back."""
    shot('02-details')
    texts('details')
    tap('הפעל') or tap('צפה')
    time.sleep(6)
    donation()
    watch(f'03-{tag}', 6, 10, 15)
    inside()
    sh('shell', 'input', 'tap', '540', '700')
    time.sleep(0.7)
    shot('04-controls')
    texts('controls')
    key('back', gap=3)
    shot('05-back')
    texts('back')


def phone_movie():
    # The search screen: a film by name, so the route never lands on a channel.
    tap('חיפוש')
    time.sleep(4)
    if not tap('חייל הצללים'):
        inside()
        sh('shell', 'input', 'tap', '200', '800')
    time.sleep(6)
    donation()
    phone_play('player')


def views(tag):
    """The native view tree of the visible activity, with bounds."""
    d = sh('shell', 'dumpsys', 'activity', 'top')
    i = d.rfind('View Hierarchy')
    for l in d[i:].splitlines()[:140]:
        print('VIEW', tag, mask(l)[:200], flush=True)


def phone_live():
    tap('קטגוריות')
    time.sleep(3)
    shot('01-categories')
    tap('שידורים חיים')
    time.sleep(6)
    shot('01-live')
    tap('LIVE')
    time.sleep(6)
    donation()
    shot('02-details')
    tap('צפה')
    watch('03-playing', 8, 25, 25)
    texts('playing')
    r = tree()
    for n in (r.iter('node') if r is not None else []):
        if label(n):
            say('box', label(n), box(n))
    views('playing')
    shot('04-after')
    # Is "try again" whole every time the error screen comes back?
    for i in range(14):
        b = sh('exec-out', 'screencap', '-p', raw=True)
        try:
            im = Image.open(io.BytesIO(b)).convert('L')
        except Exception:
            continue
        w, h = im.size
        # The light button and the lines of text, by brightness of each row.
        lit = [y for y in range(int(h * .3), int(h * .75), 4)
               if max(im.crop((int(w * .3), y, int(w * .7), y + 1)).getdata()) > 120]
        say('error screen', i, 'lit rows', len(lit), 'last', round(lit[-1] / h, 3) if lit else None)
        time.sleep(2)
    out = sh('shell', 'dumpsys SurfaceFlinger | grep -i -A3 transparentRegion | head -40')
    say('regions', str(out)[:1500])
    shot('04-late')
    key('back', gap=3)
    shot('05-back')


def phone_tabs():
    tap('חיפוש')
    time.sleep(4)
    shot('02-search')
    tap('✕')
    time.sleep(2)
    # The profile tab opens Google's page when signed out, so it is last.
    for i, name in enumerate(('מועדפים', 'תמיכה', 'בית', 'קטגוריות')):
        if tap(name):
            time.sleep(4)
            shot(f'03-tab{i}')
            texts(name)
            if name in ('תמיכה', 'קטגוריות'):
                key('back', gap=3)


def clock():
    """Film position in seconds as the player shows it, and the time it was read."""
    r = tree()
    now = float(sh('shell', 'cat /proc/uptime').split()[0])
    for n in (r.iter('node') if r is not None else []):
        m = re.match(r'([\d:]+) / [\d:]+$', n.get('text') or '')
        if m:
            s = 0
            for x in m[1].split(':'):
                s = s * 60 + int(x)
            return s, now
    return None


def tv_speed():
    """The speed button: does the film really run faster, from the same place?"""
    if not find('x', 'right', limit=5):
        return
    for want in ('1x', '1.5x', '2x', '1x'):
        r = tree()
        on = [label(n) for n in r.iter('node') if n.get('focused') == 'true'] if r is not None else '?'
        a = clock()
        shot('09-speed-' + want)
        time.sleep(14)
        b = clock()
        real = round((b[0] - a[0]) / (b[1] - a[1]), 2) if a and b else '?'
        say('SPEED button', on, 'expected', want, '| film seconds per real second', real, a, b)
        key('ok', gap=0.7)       # the controls are hidden by now: this only shows them
        if want != '1x' or on == ['1x']:
            key('ok', gap=2.5)


def stays_on(tag, secs=70):
    """With a 15 s screen timer and nobody touching: does the screen stay on?"""
    sh('shell', 'settings', 'put', 'system', 'screen_off_timeout', '15000')
    t = time.time()
    seen = []
    while time.time() - t < secs:
        time.sleep(5)
        p = sh('shell', 'dumpsys power | grep -E "mWakefulness=|policy="')
        wake = re.search(r'mWakefulness=(\w+)', p)
        light = re.search(r'policy=(\w+)', p)
        seen.append((wake[1] if wake else '?') + '/' + (light[1] if light else '?'))
    say('SCREEN', tag, '|', ' '.join(seen))
    ok = all(x.startswith('Awake') for x in seen)
    say('SCREEN', tag, '=>', 'stayed on' if ok else 'WENT DARK')
    sh('shell', 'settings', 'put', 'system', 'screen_off_timeout', '1800000')
    if not ok:
        sh('shell', 'input', 'keyevent', '224')
        sh('shell', 'wm', 'dismiss-keyguard')
        time.sleep(3)
    return ok


def home_again():
    for _ in range(4):
        r = tree()
        if r is not None and any('שידורים חיים' in label(n) for n in r.iter('node')):
            return
        key('back', gap=3)


def screen_test():
    sh('shell', 'settings', 'put', 'global', 'stay_on_while_plugged_in', '0')
    say('SCREEN timer was', sh('shell', 'settings', 'get', 'system', 'screen_off_timeout'))
    if KIND == 'tv':
        walk('to card', 'down', 'down')
        key('ok', gap=7)
        donation()
        find('הפעל', 'up', 'left', 'right', 'down')
        key('ok', gap=6)
        donation()
    else:
        tap('חיפוש')
        time.sleep(4)
        inside()
        sh('shell', 'input', 'tap', '200', '800')
        time.sleep(6)
        donation()
        tap('הפעל') or tap('צפה')
        time.sleep(6)
        donation()
    time.sleep(12)
    frames('film before')
    stays_on('film')
    frames('film after')
    shot('10-film')
    home_again()
    if KIND == 'tv':
        for _ in range(3):
            key('up', gap=0.6)
        key('down', gap=1)
        if not find('ערוץ 16', 'down', 'left', 'left', 'left', 'right', limit=16):
            shot('11-lost')
        key('ok', gap=6)
        donation()
        key('ok', gap=12)
    else:
        tap('בית')
        time.sleep(3)
        tap('ערוץ ההומור') or tap('16')
        time.sleep(6)
        donation()
        tap('צפה בשידור החי')
        time.sleep(12)
    frames('live before')
    stays_on('live')
    frames('live after')
    shot('12-live')
    home_again()
    # The other way round: with no film playing the timer must work.
    stays_on('home, nothing playing', 45)


tv_screen = phone_screen = screen_test


try:
    skip()
    globals()[f'{KIND}_{ROUTE}']()
except LeftApp as e:
    say('LEFT THE APP, stopping:', e)
    shot('99-left')
finally:
    say('process', alive())
    crashes()
# walk: 1.1.0, all routes
