"""Clean-profile verification of the Robin Windows package (issue #18).

Tests the actual distribution artifact: extracts the zip into a path
containing spaces and Chinese characters, simulates a fresh Windows user
(minimal environment, no Java/Bun/Node on PATH, no JAVA_HOME, no ROBIN_*
variables, brand-new profile), and drives the real TUI through ConPTY.

Usage: py scripts/verify-windows-package.py [path-to-zip]
Requires: pywinpty (py -m pip install pywinpty). Windows only.

This runs on the build machine with an isolated fresh profile; it is not a
substitute for a final check on a separate pristine machine or VM.
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

try:
    from winpty import PTY
except ImportError:
    sys.exit("pywinpty is required: py -m pip install pywinpty")

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

REPO = Path(__file__).resolve().parent.parent
ZIP = Path(sys.argv[1]) if len(sys.argv) > 1 else REPO / ".pack" / "robin-win-x64.zip"

# The extraction root and the user profile both contain spaces and Chinese
# characters, like a real download folder on a Chinese Windows machine.
root = tempfile.mkdtemp(prefix="robin 干净环境 ")
with zipfile.ZipFile(ZIP) as z:
    z.extractall(root)
PKG = os.path.join(root, "robin-win-x64")
assert os.path.isfile(os.path.join(PKG, "robin.exe")), "zip did not contain robin.exe"

profile = os.path.join(root, "用户配置")
local = os.path.join(profile, "AppData", "Local")
tmp = os.path.join(root, "临时文件")
for d in (local, tmp, os.path.join(profile, "AppData", "Roaming")):
    os.makedirs(d, exist_ok=True)

env = {
    "SYSTEMROOT": r"C:\Windows",
    "windir": r"C:\Windows",
    "COMSPEC": r"C:\Windows\System32\cmd.exe",
    "PATHEXT": ".COM;.EXE;.BAT;.CMD",
    "PATH": r"C:\Windows\System32;C:\Windows",
    "TEMP": tmp,
    "TMP": tmp,
    "USERPROFILE": profile,
    "HOMEDRIVE": "C:",
    "HOMEPATH": "\\Users\\clean",
    "LOCALAPPDATA": local,
    "APPDATA": os.path.join(profile, "AppData", "Roaming"),
    "PROGRAMDATA": r"C:\ProgramData",
    "OS": "Windows_NT",
    "PROCESSOR_ARCHITECTURE": "AMD64",
    "NUMBER_OF_PROCESSORS": os.environ.get("NUMBER_OF_PROCESSORS", "4"),
}

failures = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ((" | " + detail) if detail else ""), flush=True)
    if not ok:
        failures.append(name)


def run_cmd(args, timeout=90):
    return subprocess.run([os.path.join(PKG, "robin.cmd")] + args, env=env, cwd=PKG,
                          capture_output=True, text=True, timeout=timeout)


class Screen:
    """Minimal VT screen buffer: ConPTY sends diff-rendered output with cursor
    positioning, so plain ANSI stripping cannot reconstruct the visible frame."""

    def __init__(self, cols, rows):
        self.cols, self.rows = cols, rows
        self.grid = [[" "] * cols for _ in range(rows)]
        self.x = self.y = 0
        self.pending = ""

    def feed(self, text):
        text = self.pending + text
        i, n = 0, len(text)
        while i < n:
            c = text[i]
            if c == "\x1b":
                if i + 1 >= n:
                    break
                nxt = text[i + 1]
                if nxt == "[":
                    j = i + 2
                    while j < n and not (0x40 <= ord(text[j]) <= 0x7E):
                        j += 1
                    if j >= n:
                        break
                    self.csi(text[i + 2:j], text[j])
                    i = j + 1
                    continue
                if nxt == "]":
                    j = text.find("\x07", i + 2)
                    k = text.find("\x1b\\", i + 2)
                    if j == -1 and k == -1:
                        break
                    end = j if j != -1 and (k == -1 or j < k) else k + 1
                    i = end + 1
                    continue
                i += 2
                continue
            if c == "\r":
                self.x = 0
            elif c == "\n":
                self.scroll()
            elif c == "\b":
                self.x = max(0, self.x - 1)
            elif c >= " ":
                if self.x >= self.cols:
                    self.x = 0
                    self.scroll()
                self.grid[self.y][self.x] = c
                self.x += 1
            i += 1
        self.pending = text[i:]

    def scroll(self):
        self.y += 1
        if self.y >= self.rows:
            self.grid.pop(0)
            self.grid.append([" "] * self.cols)
            self.y = self.rows - 1

    def csi(self, params, final):
        if params.startswith(("?", ">", "<", "=")):
            return
        nums = [int(p) if p.isdigit() else 0 for p in params.split(";")]
        if final in ("H", "f"):
            row = (nums[0] if nums and nums[0] else 1) - 1
            col = (nums[1] if len(nums) > 1 and nums[1] else 1) - 1
            self.y = min(max(row, 0), self.rows - 1)
            self.x = min(max(col, 0), self.cols - 1)
        elif final == "A":
            self.y = max(0, self.y - max(nums[0] if nums else 1, 1))
        elif final == "B":
            self.y = min(self.rows - 1, self.y + max(nums[0] if nums else 1, 1))
        elif final == "C":
            self.x = min(self.cols - 1, self.x + max(nums[0] if nums else 1, 1))
        elif final == "D":
            self.x = max(0, self.x - max(nums[0] if nums else 1, 1))
        elif final == "G":
            self.x = min(max((nums[0] if nums else 1) - 1, 0), self.cols - 1)
        elif final == "d":
            self.y = min(max((nums[0] if nums else 1) - 1, 0), self.rows - 1)
        elif final == "J":
            mode = nums[0] if nums else 0
            if mode == 2:
                self.grid = [[" "] * self.cols for _ in range(self.rows)]
            elif mode == 0:
                for x in range(self.x, self.cols):
                    self.grid[self.y][x] = " "
                for y in range(self.y + 1, self.rows):
                    self.grid[y] = [" "] * self.cols
        elif final == "K":
            mode = nums[0] if nums else 0
            if mode == 0:
                for x in range(self.x, self.cols):
                    self.grid[self.y][x] = " "
            elif mode == 1:
                for x in range(self.x + 1):
                    self.grid[self.y][x] = " "
            elif mode == 2:
                self.grid[self.y] = [" "] * self.cols

    def text(self):
        return "\n".join("".join(row).rstrip() for row in self.grid)


# --- Phase A: command mode on a fresh profile, from the extracted zip ---
r = run_cmd(["--version"])
check("robin.cmd --version (zip copy, spaced+CJK path)", r.returncode == 0 and r.stdout.strip() == "robin 0.2.0",
      (r.stdout + r.stderr).strip()[:200])

r = run_cmd(["track", "add", "Midnight Walk", "North Harbor"])
track = None
try:
    track = json.loads(r.stdout)
except Exception:
    pass
check("track add on fresh profile", r.returncode == 0 and track is not None and track.get("title") == "Midnight Walk",
      (r.stdout + r.stderr).strip()[:300])

db = os.path.join(local, "Robin", "robin.db")
check("library created in fresh CJK LOCALAPPDATA", os.path.isfile(db), db)

r = run_cmd(["track", "list"])
try:
    page = json.loads(r.stdout)
except Exception:
    page = {}
check("track list shows the saved track", page.get("total") == 1, r.stdout.strip()[:200])

# --- Phase B: the real TUI through ConPTY ---
pty = PTY(100, 30)
envblock = "".join(f"{k}={v}\0" for k, v in env.items())
pty.spawn(env["COMSPEC"], cmdline=r'cmd.exe /c "' + os.path.join(PKG, "robin.cmd") + '"',
          cwd=PKG, env=envblock)
buffer = ""
screen = Screen(100, 30)


def read_until(predicate, timeout, label):
    global buffer
    deadline = time.time() + timeout
    while time.time() < deadline:
        chunk = ""
        if pty.isalive():
            chunk = pty.read()
            if chunk:
                # ConPTY can wait for the terminal host's primary device attributes
                # before it starts forwarding the application's screen.
                if "\x1b[c" in buffer[-2:] + chunk:
                    pty.write("\x1b[?1;2c")
                buffer += chunk
                screen.feed(chunk)
        if predicate(screen.text()):
            return True
        if not pty.isalive() and not chunk:
            break
        time.sleep(0.1)
    print("---- last screen before timeout: " + label + " ----", flush=True)
    dump = REPO / ".pack" / "tui-output.txt"
    dump.parent.mkdir(parents=True, exist_ok=True)
    dump.write_text("RAW:\n" + buffer + "\n\nSCREEN:\n" + screen.text(), encoding="utf-8")
    print(screen.text(), flush=True)
    return False


def press(text, wait=0.25):
    pty.write(text)
    time.sleep(wait)


ok = read_until(lambda t: "Local playlists" in t and "Create a playlist" in t, 60, "TUI startup")
check("TUI starts in Playlists and opens the local catalog", ok)

if ok:
    press("2")
    ok = read_until(lambda t: "Midnight Walk" in t and "Library" in t, 30, "open library")
    check("2 opens the local library", ok)

if ok:
    press("a")
    press("River Bend")
    press("\r")
    press("The Lanterns")
    press("\r", 0.4)
    ok = read_until(lambda t: 'Added "River Bend" by The Lanterns.' in t, 30, "add through TUI")
    check("add a track through the TUI", ok)

    press("f", 0.4)
    ok = read_until(lambda t: 'Marked "Midnight Walk" as a favorite.' in t and "♥ Midnight Walk" in t,
                    30, "favorite toggle")
    check("f marks the selected track as favorite", ok)

    press("/")
    press("river")
    press("\r", 0.4)
    ok = read_until(lambda t: 'Search "river" - 1 match' in t and "River Bend" in t, 30, "search")
    check("/ searches and filters the list", ok)

    press("/")
    press("\x1b", 0.4)
    ok = read_until(lambda t: "Library - 2 tracks" in t, 30, "clear search")
    check("Escape in search clears the filter", ok)

    press("l", 0.4)
    ok = read_until(lambda t: "Recorded a listen for" in t, 30, "record a listen")
    check("l records a listen", ok)

    press("h", 0.4)
    ok = read_until(lambda t: "Listening history" in t and ("Midnight Walk" in t or "River Bend" in t),
                    30, "history screen")
    check("h shows the recorded listen", ok)

    press("\x1b", 0.4)
    ok = read_until(lambda t: "Library - 2 tracks" in t, 30, "back to library")
    check("Escape returns from history to the library", ok)

    press("q")
    deadline = time.time() + 20
    while pty.isalive() and time.time() < deadline:
        try:
            buffer += pty.read()
        except Exception:
            pass
        time.sleep(0.1)
    time.sleep(0.5)
    exitstatus = pty.get_exitstatus() if not pty.isalive() else None
    check("q quits the TUI cleanly", not pty.isalive() and exitstatus == 0, f"exit={exitstatus}")

# --- Phase C: persistence after the TUI session ---
r = run_cmd(["track", "list"])
try:
    page = json.loads(r.stdout)
except Exception:
    page = {}
items = {t["title"]: t for t in page.get("items", [])}
check("both tracks persist after the TUI exits", sorted(items) == ["Midnight Walk", "River Bend"], str(sorted(items)))
check("favorite state persists", items.get("Midnight Walk", {}).get("favorite") is True,
      str(items.get("Midnight Walk", {}).get("favorite")))

print("\nRESULT: " + ("ALL PASS" if not failures else f"{len(failures)} FAILURES: {failures}"), flush=True)
print("clean root: " + root, flush=True)
sys.exit(1 if failures else 0)
