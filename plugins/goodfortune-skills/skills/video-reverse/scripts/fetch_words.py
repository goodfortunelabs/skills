"""Download a video (yt-dlp) and/or transcribe it with word times (faster-whisper).
Runs under a Python that has both (see VIDEO_REVERSE_PYTHON in analyze.py)
  fetch_words.py download URL OUT_DIR          -> prints the downloaded file path
  fetch_words.py words VIDEO OUT_JSON [MODEL]  -> writes [{"w","s","e"}...] (default model small.en, CPU)
"""
import json, os, subprocess, sys


def download(url, out_dir):
    import yt_dlp
    os.makedirs(out_dir, exist_ok=True)
    opts = {"quiet": True, "no_warnings": True, "outtmpl": os.path.join(out_dir, "source.%(ext)s"),
            "format": "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080]/b", "merge_output_format": "mp4",
            "js_runtimes": {"node": {}, "deno": {}}}
    with yt_dlp.YoutubeDL(opts) as y:
        info = y.extract_info(url, download=True)
    meta = {k: info.get(k) for k in ("title", "channel", "uploader", "upload_date", "duration", "view_count", "webpage_url")}
    json.dump(meta, open(os.path.join(out_dir, "source_meta.json"), "w", encoding="utf-8"), indent=1)
    print(os.path.join(out_dir, "source.mp4"))


def words(video, out_json, model="small.en"):
    import numpy as np
    from faster_whisper import WhisperModel
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", video, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    m = WhisperModel(model, device="cpu", compute_type="int8")
    segs, info = m.transcribe(np.frombuffer(raw, np.float32), word_timestamps=True, vad_filter=True)
    out = [{"w": w.word.strip(), "s": round(w.start, 2), "e": round(w.end, 2)}
           for sg in segs for w in (sg.words or []) if w.word.strip()]
    json.dump(out, open(out_json, "w", encoding="utf-8"), indent=0)
    print(f"{len(out)} words")


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "download":
        download(sys.argv[2], sys.argv[3])
    elif cmd == "words":
        words(sys.argv[2], sys.argv[3], *(sys.argv[4:5]))
