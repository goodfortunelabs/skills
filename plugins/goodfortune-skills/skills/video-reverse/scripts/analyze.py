"""Measure a video for reverse engineering its editing style. System python (librosa, numpy, PIL).

  python analyze.py <video file or URL> <out_dir> [--no-words] [--whisper small.en] [--cut-hi 0.30] [--cut-lo 0.10]

Writes to out_dir: analysis.json (all measurements), REPORT.md (measured facts), frames/ (one still per shot),
sheets/ (numbered contact sheets for Claude to read), audio.wav, words.json.
Everything here is MEASURED from the file. Inference (style, intent, tools) is Claude's job, in EVIDENCE.md.
"""
import argparse, json, math, os, re, subprocess, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
# Python that has yt-dlp + faster-whisper installed. Set VIDEO_REVERSE_PYTHON to use a venv;
# otherwise the Python running this script is used (pip install yt-dlp faster-whisper).
VENV = os.environ.get("VIDEO_REVERSE_PYTHON") or sys.executable


def run(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", **kw)


def probe(path):
    j = json.loads(run(["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", path]).stdout)
    v = next(s for s in j["streams"] if s["codec_type"] == "video")
    a = next((s for s in j["streams"] if s["codec_type"] == "audio"), None)
    num, den = map(int, v.get("avg_frame_rate", "30/1").split("/"))
    return {"duration": float(j["format"]["duration"]), "width": v["width"], "height": v["height"],
            "fps": round(num / den, 3) if den else 30.0, "vcodec": v["codec_name"],
            "has_audio": a is not None, "encoder": j["format"].get("tags", {}).get("encoder")}


def frame_stats(path, out_dir):
    """One ffmpeg pass: per-frame scene-change score, mean brightness and saturation."""
    out = os.path.join(out_dir, "_frames_meta.txt")   # relative name in cwd=out_dir: no drive-colon escaping
    vf = "scale=192:-2,signalstats,select='gte(scene\\,0)',metadata=print:file=_frames_meta.txt"
    r = run(["ffmpeg", "-v", "error", "-i", os.path.abspath(path), "-vf", vf, "-an", "-f", "null", "-"], cwd=out_dir)
    if r.returncode:
        sys.exit("ffmpeg frame pass failed: " + r.stderr[-800:])
    rows, cur = [], None
    for line in open(out, encoding="utf-8", errors="replace"):
        m = re.match(r"frame:\s*\d+\s+pts:\s*\S+\s+pts_time:(\S+)", line)
        if m:
            cur = {"t": float(m.group(1))}; rows.append(cur); continue
        m = re.match(r"lavfi\.(scene_score|signalstats\.YAVG|signalstats\.SATAVG)=(\S+)", line.strip())
        if m and cur is not None:
            cur[{"scene_score": "s", "signalstats.YAVG": "y", "signalstats.SATAVG": "sat"}[m.group(1)]] = float(m.group(2))
    os.remove(out)
    return rows


def find_cuts(rows, fps, hi, lo):
    """Hard cuts: score >= hi. Soft cuts: a local peak >= lo that stands well above its neighbors
    (catches same-scene jump cuts and low-contrast cuts). Black/white flashes from brightness."""
    s = np.array([r.get("s", 0.0) for r in rows]); t = np.array([r["t"] for r in rows])
    y = np.array([r.get("y", 128) for r in rows])
    cuts, min_gap = [], 0.2
    for i in range(1, len(s)):
        w = s[max(0, i - 8):i + 9]
        others = np.delete(w, min(8, i))
        base = float(np.median(others)) if len(others) else 0.0
        peak = s[i] == w.max()
        kind = None
        if s[i] >= hi and peak:
            kind = "hard"
        elif s[i] >= lo and peak and s[i] >= 4 * max(base, 0.01):
            kind = "soft"
        if kind and (not cuts or t[i] - cuts[-1]["t"] >= min_gap):
            cuts.append({"t": round(float(t[i]), 3), "score": round(float(s[i]), 3), "kind": kind})
    flashes = []
    for i in range(1, len(y)):
        for name, cond in (("black", y[i] < 18), ("white", y[i] > 235)):
            if cond and not (y[i - 1] < 18 if name == "black" else y[i - 1] > 235):
                flashes.append({"t": round(float(t[i]), 3), "type": name})
    return cuts, flashes


def shots_from(cuts, rows, duration):
    edges = [0.0] + [c["t"] for c in cuts] + [duration]
    t = np.array([r["t"] for r in rows]); s = np.array([r.get("s", 0) for r in rows])
    y = np.array([r.get("y", 0) for r in rows]); sat = np.array([r.get("sat", 0) for r in rows])
    shots = []
    for i in range(len(edges) - 1):
        a, b = edges[i], edges[i + 1]
        m = (t > a + 0.05) & (t < b - 0.05)
        motion = float(np.mean(s[m])) if m.any() else 0.0
        shots.append({"n": i + 1, "start": round(a, 3), "end": round(b, 3), "dur": round(b - a, 3),
                      "motion": round(motion, 4), "bright": round(float(np.mean(y[m])) if m.any() else 0, 1),
                      "sat": round(float(np.mean(sat[m])) if m.any() else 0, 1),
                      "cut_in": next((c["kind"] for c in cuts if abs(c["t"] - a) < 1e-6), "start")})
    return shots


def grab_frames(path, shots, out_dir, width):
    fd = os.path.join(out_dir, "frames"); os.makedirs(fd, exist_ok=True)
    for sh in shots:
        tm = sh["start"] + sh["dur"] / 2
        f = os.path.join(fd, f"shot_{sh['n']:03d}.jpg")
        run(["ffmpeg", "-v", "error", "-y", "-ss", f"{tm:.3f}", "-i", path, "-frames:v", "1",
             "-vf", f"scale={width}:-2", "-q:v", "3", f])
        sh["frame"] = os.path.relpath(f, out_dir).replace("\\", "/")


def palette(img, k=5):
    from PIL import Image
    q = img.convert("RGB").resize((96, 96)).quantize(colors=k, method=Image.Quantize.MEDIANCUT)
    pal = q.getpalette()[:k * 3]; counts = sorted(q.getcolors(), reverse=True)
    tot = sum(c for c, _ in counts)
    return [{"hex": "#%02x%02x%02x" % tuple(pal[i * 3:i * 3 + 3]), "share": round(c / tot, 3)} for c, i in counts]


def colors(shots, out_dir):
    from PIL import Image
    imgs = []
    for sh in shots:
        p = os.path.join(out_dir, sh["frame"])
        if os.path.exists(p):
            im = Image.open(p); imgs.append(im.copy()); sh["palette"] = palette(im)
            hsv = np.asarray(im.convert("HSV").resize((64, 64)), dtype=float)
            r, g, b = [np.asarray(im.convert("RGB").resize((64, 64)), dtype=float)[..., c].mean() for c in range(3)]
            sh["warmth"] = round((r - b) / 255, 3)
    if not imgs:
        return {}
    strip = Image.new("RGB", (64 * len(imgs), 64))
    for i, im in enumerate(imgs):
        strip.paste(im.convert("RGB").resize((64, 64)), (64 * i, 0))
    return {"overall_palette": palette(strip, 8),
            "mean_warmth": round(float(np.mean([s.get("warmth", 0) for s in shots])), 3)}


def contact_sheets(shots, out_dir, per=12, cols=4):
    from PIL import Image, ImageDraw
    sd = os.path.join(out_dir, "sheets"); os.makedirs(sd, exist_ok=True)
    paths = []
    for k in range(0, len(shots), per):
        grp = [s for s in shots[k:k + per] if os.path.exists(os.path.join(out_dir, s["frame"]))]
        if not grp:
            continue
        ims = [Image.open(os.path.join(out_dir, s["frame"])).convert("RGB") for s in grp]
        w, h = ims[0].size; lab = 34; rows = math.ceil(len(ims) / cols)
        try:
            from PIL import ImageFont
            font = ImageFont.truetype("arialbd.ttf", 22)
        except Exception:
            font = None
        sheet = Image.new("RGB", (cols * w, rows * (h + lab)), (20, 20, 20)); d = ImageDraw.Draw(sheet)
        for i, (im, s) in enumerate(zip(ims, grp)):
            x, y = (i % cols) * w, (i // cols) * (h + lab)
            sheet.paste(im.resize((w, h)), (x, y + lab))
            d.text((x + 6, y + 6), f"#{s['n']}  {s['start']:.2f}s  ({s['dur']:.2f}s)", fill=(255, 220, 80), font=font)
        p = os.path.join(sd, f"sheet_{k // per + 1:02d}.jpg"); sheet.save(p, quality=85); paths.append(p)
    return [os.path.relpath(p, out_dir).replace("\\", "/") for p in paths]


def audio(path, out_dir, cuts, words):
    import librosa
    wav = os.path.join(out_dir, "audio.wav")
    run(["ffmpeg", "-v", "error", "-y", "-i", path, "-vn", "-ac", "1", "-ar", "22050", wav])
    y, sr = librosa.load(wav, sr=22050)
    if len(y) == 0:
        return {}
    tempo, beats = librosa.beat.beat_track(y=y, sr=sr)
    bt = librosa.frames_to_time(beats, sr=sr)
    onset_env = librosa.onset.onset_strength(y=y, sr=sr)
    on = librosa.onset.onset_detect(onset_envelope=onset_env, sr=sr, units="time", backtrack=False)
    strength = onset_env[librosa.time_to_frames(on, sr=sr)] if len(on) else np.array([])
    hits = sorted(zip(on, strength), key=lambda x: -x[1])[:15]
    hop = 512; rms = librosa.feature.rms(y=y, hop_length=hop)[0]; rt = librosa.frames_to_time(np.arange(len(rms)), sr=sr, hop_length=hop)
    db = 20 * np.log10(np.maximum(rms, 1e-6))
    h, p = librosa.effects.hpss(y)
    res = {"tempo_bpm": round(float(np.atleast_1d(tempo)[0]), 1), "beats": [round(float(b), 3) for b in bt],
           "loudest_hits": [{"t": round(float(a), 3), "strength": round(float(b), 2)} for a, b in hits],
           "harmonic_percussive_db": round(float(10 * np.log10((np.sum(h ** 2) + 1e-9) / (np.sum(p ** 2) + 1e-9))), 1),
           "rms_curve_db": [round(float(np.mean(db[(rt >= i) & (rt < i + 0.5)])), 1) for i in np.arange(0, rt[-1], 0.5)]}
    r = run(["ffmpeg", "-v", "info", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"])
    for key, pat in (("lufs_integrated", r"I:\s+(-?[\d.]+) LUFS"), ("lra_lu", r"LRA:\s+(-?[\d.]+) LU"), ("true_peak_dbtp", r"Peak:\s+(-?[\d.]+) dBFS")):
        m = re.findall(pat, r.stderr); res[key] = float(m[-1]) if m else None
    ct = np.array([c["t"] for c in cuts])
    if len(ct) and len(bt):
        res["cuts_on_beat_pct"] = round(100 * float(np.mean([np.min(np.abs(bt - c)) <= 0.07 for c in ct])), 1)
    if len(ct) and len(on):
        res["cuts_on_audio_hit_pct"] = round(100 * float(np.mean([np.min(np.abs(on - c)) <= 0.07 for c in ct])), 1)
    if words:
        speech = np.zeros_like(rt, dtype=bool)
        for w in words:
            speech |= (rt >= w["s"]) & (rt <= w["e"])
        gaps = (~speech) & (rt > words[0]["s"]) & (rt < words[-1]["e"])
        if speech.any() and gaps.sum() > 20:
            res["voice_db"] = round(float(np.median(db[speech])), 1)
            res["gap_db"] = round(float(np.median(db[gaps])), 1)
            res["bed_under_voice_db"] = round(res["voice_db"] - res["gap_db"], 1)
    return res


def word_stats(words, cuts, duration):
    if not words:
        return {}
    ws = np.array([w["s"] for w in words]); ct = np.array([c["t"] for c in cuts])
    span = max(words[-1]["e"] - words[0]["s"], 1e-3)
    out = {"count": len(words), "wpm": round(len(words) / span * 60, 1),
           "first_word_at": words[0]["s"], "hook_first_3s": " ".join(w["w"] for w in words if w["s"] < 3.0),
           "text": " ".join(w["w"] for w in words)}
    if len(ct):
        out["cuts_on_word_start_pct"] = round(100 * float(np.mean([np.min(np.abs(ws - c)) <= 0.12 for c in ct])), 1)
    return out


def pacing(shots, duration):
    d = np.array([s["dur"] for s in shots])
    buckets = [sum(1 for s in shots if b <= s["start"] < b + 5) for b in range(0, int(math.ceil(duration)), 5)]
    first3 = [s["dur"] for s in shots if s["start"] < 3]
    return {"shots": len(shots), "cuts_per_min": round((len(shots) - 1) / duration * 60, 1),
            "shot_len_mean": round(float(d.mean()), 2), "shot_len_median": round(float(np.median(d)), 2),
            "shot_len_min": round(float(d.min()), 2), "shot_len_max": round(float(d.max()), 2),
            "shot_len_mean_first_3s": round(float(np.mean(first3)), 2) if first3 else None,
            "shots_per_5s": buckets,
            "motion_mean": round(float(np.mean([s["motion"] for s in shots])), 4),
            "static_shot_pct": round(100 * float(np.mean([s["motion"] < 0.004 for s in shots])), 1)}


def report(a, out_dir):
    p, au, w, c = a["pacing"], a.get("audio", {}), a.get("words", {}), a.get("color", {})
    L = [f"# Measured report: {a['source']}", "",
         "Everything below is MEASURED from the file. Cut counts are a minimum (soft jump cuts can hide).", "",
         "## File", f"- {a['probe']['width']}x{a['probe']['height']}, {a['probe']['fps']} fps, {a['probe']['duration']:.2f} s, encoder tag: {a['probe'].get('encoder')}", "",
         "## Pacing",
         f"- {p['shots']} shots, {p['cuts_per_min']} cuts/min; shot length mean {p['shot_len_mean']} s, median {p['shot_len_median']} s, range {p['shot_len_min']}–{p['shot_len_max']} s",
         f"- First 3 s mean shot: {p['shot_len_mean_first_3s']} s · shots per 5 s: {p['shots_per_5s']}",
         f"- Cuts: {sum(1 for x in a['cuts'] if x['kind']=='hard')} hard, {sum(1 for x in a['cuts'] if x['kind']=='soft')} soft (possible jump/low-contrast) · flashes: {a['flashes'][:10]}",
         f"- Motion mean {p['motion_mean']} · static shots {p['static_shot_pct']}%", "",
         "## Color", f"- Overall palette: {', '.join(x['hex']+' '+str(int(x['share']*100))+'%' for x in c.get('overall_palette', []))}",
         f"- Mean warmth (R−B): {c.get('mean_warmth')}", "",
         "## Audio",
         f"- Loudness {au.get('lufs_integrated')} LUFS, LRA {au.get('lra_lu')} LU, true peak {au.get('true_peak_dbtp')} dBFS",
         f"- Tempo ≈ {au.get('tempo_bpm')} BPM · cuts on beat {au.get('cuts_on_beat_pct')}% · cuts on an audio hit {au.get('cuts_on_audio_hit_pct')}%",
         f"- Harmonic vs percussive: {au.get('harmonic_percussive_db')} dB · voice {au.get('voice_db')} dB vs gaps {au.get('gap_db')} dB (bed ≈ {au.get('bed_under_voice_db')} dB under voice)",
         f"- Loudest hits (sfx/whoosh candidates): {', '.join(str(x['t']) for x in au.get('loudest_hits', [])[:10])}", "",
         "## Words",
         f"- {w.get('count')} words, {w.get('wpm')} wpm, first word at {w.get('first_word_at')} s · cuts on a word start {w.get('cuts_on_word_start_pct')}%",
         f"- Hook (first 3 s): \"{w.get('hook_first_3s')}\"", "",
         "## Shot list", "| # | start | dur | cut | motion | bright | sat | palette |", "|---|---|---|---|---|---|---|---|"]
    for s in a["shots"]:
        L.append(f"| {s['n']} | {s['start']:.2f} | {s['dur']:.2f} | {s['cut_in']} | {s['motion']} | {s['bright']} | {s['sat']} | "
                 + " ".join(x["hex"] for x in s.get("palette", [])[:3]) + " |")
    L += ["", "Contact sheets: " + ", ".join(a["sheets"])]
    open(os.path.join(out_dir, "REPORT.md"), "w", encoding="utf-8").write("\n".join(L) + "\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src"); ap.add_argument("out")
    ap.add_argument("--no-words", action="store_true"); ap.add_argument("--whisper", default="small.en")
    ap.add_argument("--cut-hi", type=float, default=0.30); ap.add_argument("--cut-lo", type=float, default=0.10)
    ap.add_argument("--frame-width", type=int, default=360)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    src = a.src
    if re.match(r"https?://", src):
        r = run([VENV, os.path.join(HERE, "fetch_words.py"), "download", src, a.out])
        if r.returncode:
            sys.exit("download failed: " + r.stderr[-800:])
        src = r.stdout.strip().splitlines()[-1]
    pr = probe(src)
    print(f"[1/6] probe: {pr['width']}x{pr['height']} {pr['duration']:.1f}s")
    src = os.path.abspath(src)
    rows = frame_stats(src, a.out)
    cuts, flashes = find_cuts(rows, pr["fps"], a.cut_hi, a.cut_lo)
    shots = shots_from(cuts, rows, pr["duration"])
    print(f"[2/6] cuts: {len(cuts)} -> {len(shots)} shots")
    grab_frames(src, shots, a.out, a.frame_width)
    col = colors(shots, a.out); sheets = contact_sheets(shots, a.out)
    print(f"[3/6] frames + {len(sheets)} contact sheets")
    words = []
    wj = os.path.join(a.out, "words.json")
    if not a.no_words and pr["has_audio"]:
        r = run([VENV, os.path.join(HERE, "fetch_words.py"), "words", src, wj, a.whisper])
        if r.returncode == 0 and os.path.exists(wj):
            words = json.load(open(wj, encoding="utf-8"))
        else:
            print("  transcription failed:", r.stderr[-300:])
    print(f"[4/6] words: {len(words)}")
    au = audio(src, a.out, cuts, words) if pr["has_audio"] else {}
    print("[5/6] audio measured")
    meta_p = os.path.join(a.out, "source_meta.json")
    res = {"source": a.src, "file": src, "meta": json.load(open(meta_p, encoding="utf-8")) if os.path.exists(meta_p) else None,
           "probe": pr, "pacing": pacing(shots, pr["duration"]), "cuts": cuts, "flashes": flashes, "shots": shots,
           "color": col, "audio": au, "words": word_stats(words, cuts, pr["duration"]), "sheets": sheets,
           "params": {"cut_hi": a.cut_hi, "cut_lo": a.cut_lo}}
    json.dump(res, open(os.path.join(a.out, "analysis.json"), "w", encoding="utf-8"), indent=1)
    report(res, a.out)
    print(f"[6/6] wrote {os.path.join(a.out, 'REPORT.md')}")


if __name__ == "__main__":
    main()
