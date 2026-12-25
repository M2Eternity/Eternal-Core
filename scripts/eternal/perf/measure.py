"""Throwaway: measures two installed Cores on one Windows runner (branch build/3.3-perf, never merged).
usage: measure.py <workdir> <smoke|full>   workdir holds A\\ and B\\ (copies of the installed folders)."""
import ctypes, ctypes.wintypes as wt, glob, json, os, re, shutil, subprocess, sys, threading, time
import psutil

WORK, MODE = sys.argv[1], sys.argv[2]
OUT = os.path.join(WORK, "out"); os.makedirs(OUT, exist_ok=True)
LOCAL, ROAM = os.environ["LOCALAPPDATA"], os.environ["APPDATA"]
DATA = [os.path.join(LOCAL, "Aster"), os.path.join(LOCAL, "Core"), os.path.join(LOCAL, "com.m2eternity.core"), os.path.join(ROAM, "com.m2eternity.core")]
LOG = os.path.join(LOCAL, "Aster", "Logs", "aster.log")
user32, kernel32 = ctypes.WinDLL("user32"), ctypes.WinDLL("kernel32")

def exe_of(v): return os.path.join(WORK, v, "aster.exe")

def wipe():
    for d in DATA:
        for _ in range(10):
            shutil.rmtree(d, ignore_errors=True)
            if not os.path.exists(d): break
            time.sleep(0.5)

def stash(v, tag):
    for i, d in enumerate(DATA):
        if os.path.exists(d):
            to = os.path.join(WORK, "stash", v + tag, str(i)); shutil.rmtree(to, ignore_errors=True); shutil.copytree(d, to, dirs_exist_ok=True)
def unstash(v, tag):
    wipe()
    for i, d in enumerate(DATA):
        src = os.path.join(WORK, "stash", v + tag, str(i))
        if os.path.exists(src): shutil.copytree(src, d, dirs_exist_ok=True)

class Tail(threading.Thread):
    """aster.log lines with the moment they arrived (ms since the process was created)."""
    def __init__(self, born, offset):
        super().__init__(daemon=True); self.born, self.pos, self.lines, self.stop, self.buf = born, offset, [], False, b""
    def run(self):
        while not self.stop:
            self.read(); time.sleep(0.015)
    def read(self):
        try:
            with open(LOG, "rb") as f:
                f.seek(self.pos); data = f.read()
        except OSError: return
        if not data: return
        at = (time.time() - self.born) * 1000; self.pos += len(data)
        parts = (self.buf + data).split(b"\n"); self.buf = parts.pop()
        self.lines += [(round(at), p.decode("utf-8", "replace").rstrip("\r")) for p in parts]

def tree(root):
    out = [root]
    try: out += root.children(recursive=True)
    except psutil.Error: pass
    return out

def kind(p):
    try:
        n = p.name().lower()
        if "webview2" in n:
            c = " ".join(p.cmdline()); m = re.search(r"--type=([\w-]+)", c); s = re.search(r"--utility-sub-type=[\w.]*?(\w+)Service", c)
            k = m.group(1) if m else "browser"
            return "webview:" + k + (":" + s.group(1) if s and k == "utility" else "")
        return n
    except psutil.Error: return "gone"

class Cpu:
    """CPU seconds per process of the tree, kept after a process ends (its last reading)."""
    def __init__(self, root): self.root, self.seen, self.kinds = root, {}, {}
    def read(self):
        for p in tree(self.root):
            try: t = p.cpu_times()
            except psutil.Error: continue
            key = (p.pid, p._create_time if getattr(p, "_create_time", None) else 0)
            if key not in self.kinds: self.kinds[key] = kind(p)
            self.seen[key] = t.user + t.system
        by = {}
        for k, s in self.seen.items(): by[self.kinds[k]] = by.get(self.kinds[k], 0) + s
        return by

def memory(root):
    rows = {}; total = dict(procs=0, task_ws=0, private_ws=0, commit=0, ws=0, threads=0, handles=0)
    for p in tree(root):
        try:
            m = p.memory_full_info(); r = dict(procs=1, task_ws=task_manager_ws(p.pid), private_ws=m.uss, commit=m.private, ws=m.wset, threads=p.num_threads(), handles=p.num_handles())
        except psutil.Error: continue
        k = kind(p); have = rows.setdefault(k, dict.fromkeys(r, 0))
        for f in r: have[f] += r[f]; total[f] += r[f]
    return dict(total=total, by=rows)

kernel32.OpenThread.restype = wt.HANDLE; kernel32.OpenThread.argtypes = [wt.DWORD, wt.BOOL, wt.DWORD]
kernel32.GetThreadDescription.argtypes = [wt.HANDLE, ctypes.POINTER(ctypes.c_wchar_p)]
kernel32.GetThreadTimes.argtypes = [wt.HANDLE] + [ctypes.POINTER(ctypes.c_ulonglong)] * 4
kernel32.CloseHandle.argtypes = [wt.HANDLE]
class Counters2(ctypes.Structure):
    _fields_ = [("cb", wt.DWORD), ("faults", wt.DWORD)] + [(n, ctypes.c_size_t) for n in ("peak_ws", "ws", "q1", "q2", "q3", "q4", "pagefile", "peak_pagefile", "private", "private_ws")] + [("shared_commit", ctypes.c_ulonglong)]
kernel32.OpenProcess.restype = wt.HANDLE; kernel32.OpenProcess.argtypes = [wt.DWORD, wt.BOOL, wt.DWORD]
kernel32.K32GetProcessMemoryInfo.argtypes = [wt.HANDLE, ctypes.c_void_p, wt.DWORD]
def task_manager_ws(pid):
    """The private working set Task Manager shows (PROCESS_MEMORY_COUNTERS_EX2)."""
    h = kernel32.OpenProcess(0x1000, False, pid)
    if not h: return 0
    c = Counters2(); c.cb = ctypes.sizeof(c); kernel32.K32GetProcessMemoryInfo(h, ctypes.byref(c), c.cb); kernel32.CloseHandle(h)
    return c.private_ws

def threads(pid):
    out = {}
    try: ids = [t.id for t in psutil.Process(pid).threads()]
    except psutil.Error: return out
    for i in ids:
        h = kernel32.OpenThread(0x0040 | 0x0800, False, i)
        if not h: continue
        d = ctypes.c_wchar_p(); v = [ctypes.c_ulonglong() for _ in range(4)]
        kernel32.GetThreadDescription(h, ctypes.byref(d)); kernel32.GetThreadTimes(h, *[ctypes.byref(x) for x in v])
        out[i] = (d.value or "", (v[2].value + v[3].value) / 1e7); kernel32.CloseHandle(h)
    return out

def windows(pids):
    found = []
    @ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
    def each(h, _):
        pid = wt.DWORD(); user32.GetWindowThreadProcessId(h, ctypes.byref(pid))
        if pid.value in pids and user32.IsWindowVisible(h):
            t = ctypes.create_unicode_buffer(200); user32.GetWindowTextW(h, t, 200); r = wt.RECT(); user32.GetWindowRect(h, ctypes.byref(r))
            found.append(dict(title=t.value, rect=[r.left, r.top, r.right, r.bottom], front=user32.GetForegroundWindow() == h))
        return True
    user32.EnumWindows(each, 0); return found

def shot(name):
    try:
        from PIL import ImageGrab
        ImageGrab.grab().convert("RGB").save(os.path.join(OUT, name + ".jpg"), quality=60)
    except Exception as e: print("shot", e)

def kill_all():
    for p in psutil.process_iter(["name", "exe"]):
        if (p.info["exe"] or "").lower().startswith(WORK.lower()):
            for q in tree(p)[::-1]:
                try: q.kill()
                except psutil.Error: pass
    time.sleep(2)

def close(root):
    subprocess.run(["taskkill", "/PID", str(root.pid)], capture_output=True)
    try: root.wait(8); how = "closed"
    except psutil.TimeoutExpired: how = "ended"
    kill_all(); return how

def run(v, name, seconds, marks=(), env=None, probe=False):
    """One start. seconds: how long it lives. marks: seconds at which memory is read in full."""
    offset = os.path.getsize(LOG) if os.path.exists(LOG) else 0
    proc = subprocess.Popen([exe_of(v)], cwd=os.path.join(WORK, v), env={**os.environ, **(env or {})})
    root = psutil.Process(proc.pid); born = root.create_time()
    tail = Tail(born, offset); tail.start()
    cpu, series, mem, extra, died = Cpu(root), [], {}, {}, None
    todo = sorted(marks); shots = [15, 40] + [m for m in todo]
    window_ms = None
    while True:
        now = time.time() - born
        if proc.poll() is not None: died = dict(at=now, code=proc.returncode); break
        if window_ms is None:
            if any(w["rect"][2] - w["rect"][0] > 500 for w in windows({proc.pid})): window_ms = round(now * 1000)
            elif now < 20: time.sleep(0.02); continue
        if shots and now >= shots[0]: shot(f"{name}-{shots.pop(0)}s")
        if todo and now >= todo[0]: mem[str(todo.pop(0))] = memory(root)
        series.append((round(now, 2), cpu.read()))
        if probe and now >= 90 and not extra: extra = PROBE(root, v, name)
        if now >= seconds: break
        time.sleep(max(0.05, 5 - (time.time() - born - now)))
    pids = {p.pid for p in tree(root)} if died is None else set()
    wins = windows(pids)
    tail.stop = True; tail.join(); tail.read()
    how = close(root) if died is None else "died"
    text = "\n".join(f"{at:>7} {line}" for at, line in tail.lines)
    open(os.path.join(OUT, name + ".log"), "w", encoding="utf-8").write(text)
    native, web = {}, {}
    for at, line in tail.lines:
        if m := re.search(r"startup native (\S+) elapsed_ms=(\d+)", line): native[m[1]] = int(m[2])
        elif m := re.search(r"startup web (.+?) elapsed_ms=(\d+)", line): web[m[1]] = dict(page_ms=int(m[2]), arrived_ms=at)
    r = dict(version=v, name=name, window_ms=window_ms, native=native, web=web, cpu=series, memory=mem, windows=wins, died=died, closed=how, extra=extra, log_lines=len(tail.lines))
    json.dump(r, open(os.path.join(OUT, name + ".json"), "w"))
    print(name, "died" if died else "ok", "window", window_ms, "page-finished", native.get("webview-page-finished"),
          "welcome-finished", web.get("welcome-finished"), "lines", len(tail.lines), "windows", [w["title"] for w in wins], flush=True)
    return r

def PROBE(root, v, name):
    """Only in the probe start (never timed): threads by name, and the page's own counters over 60 s."""
    import urllib.request, websocket
    def page():
        try: targets = json.load(urllib.request.urlopen("http://127.0.0.1:9333/json", timeout=5))
        except Exception as e: return None, str(e)
        return targets, None
    targets, err = page(); out = dict(targets=[(t.get("type"), t.get("title"), t.get("url", "")[:80]) for t in targets or []], error=err)
    ws = None
    for t in targets or []:
        if t.get("type") == "page" and "tauri.localhost" in t.get("url", "") and "overlay" not in t.get("url", ""):
            ws = websocket.create_connection(t["webSocketDebuggerUrl"], timeout=60, suppress_origin=True); break
    n = [0]
    def call(method, **params):
        n[0] += 1; ws.send(json.dumps(dict(id=n[0], method=method, params=params)))
        while True:
            m = json.loads(ws.recv())
            if m.get("id") == n[0]: return m.get("result", m)
    def counters(): return {m["name"]: m["value"] for m in call("Performance.getMetrics")["metrics"]}
    if ws:
        try:
            call("Performance.enable")
            js = "JSON.stringify(performance.getEntriesByType('resource').map(e=>[e.name.replace(location.origin,''),e.initiatorType,e.decodedBodySize,Math.round(e.startTime),Math.round(e.responseEnd)]))"
            out["resources"] = json.loads(call("Runtime.evaluate", expression=js)["result"]["value"])
            out["animations"] = json.loads(call("Runtime.evaluate", expression="JSON.stringify(document.getAnimations().filter(a=>a.playState==='running').map(a=>[(a.animationName||a.constructor.name),(a.effect&&a.effect.target&&String(a.effect.target.className.baseVal??a.effect.target.className).slice(0,60))]).slice(0,60))")["result"]["value"])
            out["viewport"] = call("Runtime.evaluate", expression="matchMedia('(prefers-reduced-motion: reduce)').matches+' reduced '+innerWidth+'x'+innerHeight+' focus='+document.hasFocus()+' '+document.visibilityState")["result"]["value"]
        except Exception as e: out["cdp_error"] = str(e)
    if ws and MODE == "more":
        # Which running animation makes the page lay itself out: only one left running at a time, 4 s each.
        def rate(js):
            call("Runtime.evaluate", expression=js); time.sleep(.5); x = counters(); t = time.time(); time.sleep(4); y = counters(); d = time.time() - t
            return {k: round((y[k] - x[k]) / d, 3) for k in ("LayoutCount", "RecalcStyleCount", "TaskDuration", "LayoutDuration", "RecalcStyleDuration")}
        every = "document.getAnimations({subtree:true})"
        try:
            names = json.loads(call("Runtime.evaluate", expression=f"JSON.stringify([...new Set({every}.filter(a=>a.playState==='running').map(a=>a.animationName||a.constructor.name))])")["result"]["value"])
            alone = {"all running": rate("window.__held=" + every + ".filter(a=>a.playState==='running');1"), "all paused": rate("__held.forEach(a=>a.pause());1")}
            for x in names: alone["only " + x] = rate(f"__held.forEach(a=>(a.animationName||a.constructor.name)==={json.dumps(x)}?a.play():a.pause());1")
            call("Runtime.evaluate", expression="__held.forEach(a=>a.play());1"); out["alone"] = alone
        except Exception as e: out["alone_error"] = str(e)
    try: a = counters() if ws else None
    except Exception as e: a = None; out["cdp_error"] = str(e)
    check = os.path.join(WORK, "bc", "debug", "bootcheck.exe")
    if os.path.exists(check):
        mine = memory(root); mine["total"]["cpu_s"] = sum(Cpu(root).read().values())
        out["bootcheck"] = [subprocess.run([check, str(root.pid)], capture_output=True, text=True).stdout.strip(), mine["total"]]; print("bootcheck", out["bootcheck"], flush=True)
    ta = threads(root.pid); t0 = time.time(); time.sleep(60); tb = threads(root.pid)
    out["seconds"] = time.time() - t0
    try: out["browser_flags"] = [a for p in tree(root) if kind(p) == "webview:browser" for a in p.cmdline()[1:] if "user-data" not in a]
    except psutil.Error: pass
    if a:
        b = counters(); out["counters_start"], out["counters_end"] = a, b
        call("HeapProfiler.collectGarbage"); out["heap_after_gc"] = counters()["JSHeapUsedSize"]
        try:
            call("Profiler.enable"); call("Profiler.start"); time.sleep(20); prof = call("Profiler.stop")["profile"]
            json.dump(prof, open(os.path.join(OUT, name + ".cpuprofile"), "w"))
        except Exception as e: out["profile_error"] = str(e)
    out["threads"] = sorted(([tb[i][0], round(tb[i][1] - ta.get(i, ("", 0))[1], 3), round(tb[i][1], 3)] for i in tb), key=lambda r: -r[1])
    return out

def finish_setup():
    """What Setup writes at its end: the settings say it ran, so the next start opens Home."""
    for path in glob.glob(os.path.join(LOCAL, "Aster", "**", "user.json"), recursive=True):
        d = json.load(open(path, encoding="utf-8")); s = d.setdefault("settings", {}); a = s.get("aster")
        if not isinstance(a, dict): print("no aster block in", path, list(s)); a = s["aster"] = {}
        a.setdefault("eternal", {})["setupDone"] = True
        json.dump(d, open(path, "w", encoding="utf-8")); return path
    print("no user.json", [p for p in glob.glob(os.path.join(LOCAL, "Aster", "**"), recursive=True)][:40]); return None

def probes():
    import winreg
    flags = "--remote-debugging-port=9333 --remote-allow-origins=*"
    for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        with winreg.CreateKey(hive, r"SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments") as k: winreg.SetValueEx(k, "aster.exe", 0, winreg.REG_SZ, flags)
    for v in "AB":
        wipe(); run(v, f"first-{v}1", 40); finish_setup(); run(v, f"settle-{v}1", 40)
        run(v, f"probe-{v}", 185, [80, 180], env={"WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": flags}, probe=True)
    kill_all()

def animations_on():
    """Windows Server has them off, so the page draws its reduced-motion version; a home PC has them on."""
    for action in (0x1043,): user32.SystemParametersInfoW(action, 0, ctypes.c_void_p(1), 3)
    v = wt.BOOL(); user32.SystemParametersInfoW(0x1042, 0, ctypes.byref(v), 0); print("animations", bool(v.value), flush=True)

def made_up_games(count=60):
    """A library: programs added by hand, with made-up names, so Home is a real Home and opens from the saved library."""
    folder = os.path.join(WORK, "games"); os.makedirs(folder, exist_ok=True); path = finish_setup(); d = json.load(open(path, encoding="utf-8"))
    d["custom"] = []
    for i in range(count):
        sub = os.path.join(folder, f"Zqx Sample {i:02}"); os.makedirs(sub, exist_ok=True); exe = os.path.join(sub, f"zqxsample{i:02}.exe")
        if not os.path.exists(exe): shutil.copy(os.path.join(os.environ["SystemRoot"], "System32", "where.exe"), exe)
        d["custom"].append(dict(id=f"perf{i:02}", name=f"Zqx Sample {i:02}", path=exe, args=[]))
    a = d["settings"]["aster"]; a["completedGuides"] = "navigation control-center-widgets control-center window-dashboard game-music launch-window artwork settings library keyboard".split()
    json.dump(d, open(path, "w", encoding="utf-8"))

def homes():
    """Animations on, a library of made-up games, the guides done: closer to his Home."""
    import winreg
    animations_on()
    for v in "AB": wipe(); run(v, f"warmup-{v}", 40)
    for v in "AB":
        wipe(); run(v, f"first-{v}1", 40); made_up_games(); run(v, f"settle-{v}1", 90); run(v, f"settle-{v}2", 40); stash(v, "")
    for n in range(1, 4):
        for v in ("AB" if n % 2 else "BA"): unstash(v, ""); time.sleep(4); run(v, f"normal-{v}{n}", 165, [90, 150])
    for n in range(1, 7):
        for v in ("AB" if n % 2 else "BA"): unstash(v, ""); time.sleep(4); run(v, f"quick-{v}{n}", 30)
    flags = "--remote-debugging-port=9333 --remote-allow-origins=*"
    for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        with winreg.CreateKey(hive, r"SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments") as k: winreg.SetValueEx(k, "aster.exe", 0, winreg.REG_SZ, flags)
    for v in "AB": unstash(v, ""); run(v, f"probe-{v}", 185, [80, 180], probe=True)
    kill_all()

def more():
    """More first starts and more minutes at rest, animations on, the order turned round every time."""
    import winreg
    animations_on()
    for v in "AB": wipe(); run(v, f"warmup-{v}", 40)
    for n in range(1, 11):
        for v in ("AB" if n % 2 else "BA"): wipe(); time.sleep(3); run(v, f"first-{v}{n}", 18)
    for v in "AB":
        wipe(); run(v, f"seed-{v}1", 40); made_up_games(); run(v, f"settle-{v}1", 90); run(v, f"settle-{v}2", 40); stash(v, "")
    for n in range(1, 7):
        for v in ("AB" if n % 2 else "BA"): unstash(v, ""); time.sleep(4); run(v, f"normal-{v}{n}", 100, [60, 95])
    flags = "--remote-debugging-port=9333 --remote-allow-origins=*"
    for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        with winreg.CreateKey(hive, r"SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments") as k: winreg.SetValueEx(k, "aster.exe", 0, winreg.REG_SZ, flags)
    for v in "AB": unstash(v, ""); run(v, f"probe-{v}", 100, probe=True)
    kill_all()

def main():
    if MODE == "more": return more()
    if MODE == "probe": return probes()
    if MODE == "home": return homes()
    full = MODE == "full"
    cu = psutil.cpu_count(); info = dict(cpus=cu, ram=psutil.virtual_memory().total, mode=MODE, screen=[user32.GetSystemMetrics(0), user32.GetSystemMetrics(1)])
    json.dump(info, open(os.path.join(OUT, "machine.json"), "w")); print(info)
    for d in DATA: print(d, os.path.exists(d))
    # Warm-up, thrown away: the files of both versions in Windows' cache, WebView2 run once.
    for v in "AB": wipe(); run(v, f"warmup-{v}", 40)
    rounds = 3 if full else 1
    long, marks = (425, [90, 150, 290, 360, 420]) if full else (100, [60, 95])
    for n in range(1, rounds + 1):
        for v in "AB":
            wipe(); run(v, f"first-{v}{n}", 45, [40]); print("setup mark in", finish_setup())
            run(v, f"settle-{v}{n}", 40) if n == 1 else None   # the first start past Setup writes its caches; not counted
            if n == 1: stash(v, "")
            else: unstash(v, "")
            time.sleep(5); run(v, f"normal-{v}{n}", long, marks)
    for n in range(1, (8 if full else 2) + 1):
        for v in ("AB" if n % 2 else "BA"):
            unstash(v, ""); time.sleep(4); run(v, f"quick-{v}{n}", 30)
    for v in "AB":
        unstash(v, ""); run(v, f"probe-{v}", 185, env={"WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": "--remote-debugging-port=9333 --remote-allow-origins=*"}, probe=True)
    kill_all()

main()
