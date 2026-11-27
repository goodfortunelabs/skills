"""Compare a rebuild against the original: python compare.py original/analysis.json rebuild/analysis.json
Prints each style metric side by side and flags gaps (>20% relative, or the absolute limits below)."""
import json, sys


def get(a, path):
    for k in path.split("."):
        a = (a or {}).get(k)
    return a


METRICS = [  # (label, path, absolute tolerance or None for 20% relative)
    ("Cuts per minute", "pacing.cuts_per_min", None),
    ("Shot length mean (s)", "pacing.shot_len_mean", None),
    ("Shot length median (s)", "pacing.shot_len_median", None),
    ("First-3 s mean shot (s)", "pacing.shot_len_mean_first_3s", None),
    ("Static shots %", "pacing.static_shot_pct", 15),
    ("Motion mean", "pacing.motion_mean", None),
    ("Warmth (R-B)", "color.mean_warmth", 0.05),
    ("Loudness LUFS", "audio.lufs_integrated", 2),
    ("Loudness range LU", "audio.lra_lu", 2),
    ("Tempo BPM", "audio.tempo_bpm", 8),
    ("Cuts on beat %", "audio.cuts_on_beat_pct", 15),
    ("Cuts on audio hit %", "audio.cuts_on_audio_hit_pct", 15),
    ("Bed under voice dB", "audio.bed_under_voice_db", 4),
    ("Words per minute", "words.wpm", None),
    ("First word at (s)", "words.first_word_at", 0.5),
    ("Cuts on word start %", "words.cuts_on_word_start_pct", 20),   # whisper timing jitter moves this ~15 pts on the same video
]


def main():
    o, r = (json.load(open(p, encoding="utf-8")) for p in sys.argv[1:3])
    print(f"| Metric | Original | Rebuild | Gap |\n|---|---|---|---|")
    gaps = 0
    for label, path, tol in METRICS:
        a, b = get(o, path), get(r, path)
        if a is None or b is None:
            print(f"| {label} | {a} | {b} | n/a |"); continue
        off = abs(b - a) > tol if tol is not None else abs(b - a) > 0.2 * max(abs(a), 1e-6)
        gaps += off
        print(f"| {label} | {a} | {b} | {'**FIX** ' if off else 'ok '}{b - a:+.2f} |")
    pa = [p["hex"] for p in get(o, "color.overall_palette") or []][:5]
    pb = [p["hex"] for p in get(r, "color.overall_palette") or []][:5]
    print(f"\nPalette original: {' '.join(pa)}\nPalette rebuild:  {' '.join(pb)}")
    print(f"\n{gaps} metric(s) to fix. Then compare the contact sheets side by side (layout, type, framing).")


if __name__ == "__main__":
    main()
