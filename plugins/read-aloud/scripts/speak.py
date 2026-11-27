"""Read Claude's reply aloud. Used by the read-aloud mod.

  speak.py say [voice] [rate]   reply text on stdin; starts a detached reader and returns at once
  speak.py stop                 stops whatever is being read
  speak.py _worker <file> <voice> <rate>   (internal) the detached reader

Voice: edge-tts (Microsoft online neural voices, sends the text to speech.platform.bing.com),
played with ffplay. Retries when the server returns no audio; stays silent if it keeps failing (errors.log).
"""
import os, re, subprocess, sys, tempfile

DIR = os.path.join(tempfile.gettempdir(), "claude-read-aloud")
PIDS = os.path.join(DIR, "pids.txt")
NO_WINDOW = 0x08000000
DETACHED = 0x00000008


def clean(md: str) -> str:
    t = re.sub(r"```.*?```", " ", md, flags=re.S)                     # code blocks
    t = "\n".join(l for l in t.splitlines() if not re.match(r"\s*\|", l))   # tables
    t = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", t)                        # images
    t = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", t)                     # links -> their text
    t = re.sub(r"`([^`]*)`", lambda m: "" if re.search(r"[\\/]|\.\w{2,4}$|^[\w.-]+\(", m.group(1)) else m.group(1), t)
    t = re.sub(r"https?://\S+", " ", t)                                # bare URLs
    t = re.sub(r"\b[A-Za-z]:[\\/][^\s,;)]*", " ", t)                   # Windows paths
    t = re.sub(r"(?m)^\s{0,3}#{1,6}\s*", "", t)                        # headings
    t = re.sub(r"(?m)^\s*(?:[-*+]|\d+\.)\s+", "", t)                   # list markers
    t = re.sub(r"[*_~]{1,3}([^*_~]+)[*_~]{1,3}", r"\1", t)             # bold/italic
    t = t.replace("→", " to ").replace("≈", "about ").replace("&", " and ")
    t = re.sub(r"[ \t]+", " ", t)
    t = re.sub(r"\n{2,}", ".\n", t)
    return t.strip()


def stop():
    if not os.path.exists(PIDS):
        return
    for pid in open(PIDS).read().split():
        subprocess.run(["taskkill", "/PID", pid, "/T", "/F"], capture_output=True, creationflags=NO_WINDOW)
    os.remove(PIDS)


def say(voice, rate):
    text = clean(sys.stdin.buffer.read().decode("utf-8", "replace"))
    if len(text) < 2:
        return
    stop()
    os.makedirs(DIR, exist_ok=True)
    f = os.path.join(DIR, "reply.txt")
    open(f, "w", encoding="utf-8").write(text)
    p = subprocess.Popen([sys.executable, os.path.abspath(__file__), "_worker", f, voice, rate],
                         creationflags=DETACHED | NO_WINDOW, close_fds=True,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with open(PIDS, "a") as h:   # append: the worker may already have written its player's pid
        h.write(f" {p.pid}")


def worker(f, voice, rate):
    text = open(f, encoding="utf-8").read()
    mp3 = os.path.join(DIR, "reply.mp3")
    # Microsoft's server sometimes answers "no audio" for a moment: retry, and if it still fails
    # stay silent (the user disliked the robotic Windows voice fallback, 2026-11-19).
    import asyncio, time, edge_tts
    err = None
    for attempt in range(4):
        try:
            asyncio.run(edge_tts.Communicate(text, voice, rate=rate).save(mp3))
            if os.path.getsize(mp3) > 0:
                err = None
                break
        except Exception as e:
            err = e
        time.sleep(1.5 * (attempt + 1))
    if err is not None or not os.path.exists(mp3) or os.path.getsize(mp3) == 0:
        with open(os.path.join(DIR, "errors.log"), "a", encoding="utf-8") as h:
            h.write(f"{time.strftime('%H:%M:%S')} edge-tts failed after retries: {err!r}\n")
        return
    cmd = ["ffplay", "-nodisp", "-autoexit", "-loglevel", "quiet", mp3]
    p = subprocess.Popen(cmd, creationflags=NO_WINDOW)
    with open(PIDS, "a") as h:
        h.write(f" {p.pid}")
    p.wait()


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "say":
        say(a[1] if len(a) > 1 else "en-US-AndrewNeural", a[2] if len(a) > 2 else "+0%")
    elif a[0] == "stop":
        stop()
    elif a[0] == "_worker":
        worker(a[1], a[2], a[3])
