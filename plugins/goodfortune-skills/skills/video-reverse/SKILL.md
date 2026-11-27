---
name: video-reverse
description: Reverse engineer a video's editing style from the file alone, with evidence. Measures cuts (incl. jump cuts), pacing, colors, motion, loudness, music tempo, cuts on beat, music bed level under the voice, words per minute and the hook, then reads contact sheets and writes an evidence report (measured / inferred / unknown) plus a reusable STYLE.md, and can compare a rebuild against the original. Use when the user wants to know how a video was edited, copy an editing style for their own topic, study a competitor's Short, or check a remake against its reference.
---

# Video reverse engineering

A finished video is a locked box: no project file, layers or effect settings. This skill measures everything the file itself can show, separates evidence from guesses, and turns it into a style you can rebuild on your own topic and material.

Scripts are in the `scripts/` folder next to this SKILL.md. Needs `ffmpeg` on PATH and Python with `numpy`. For downloads and transcription it needs `yt-dlp` and `faster-whisper` (`pip install yt-dlp faster-whisper`), either in the same Python or in a venv named by the `VIDEO_REVERSE_PYTHON` environment variable.

## 1. Measure

```
python <skill folder>/scripts/analyze.py "<file or YouTube URL>" "<project>\reverse\<name>"
```

- **Where:** put the output in the film's project folder (for example `films/<name>/reverse/<ref>/`), or in the scratchpad for a quick look.
- **Speed:** a 30–60 s Short takes about 40 s. Add `--no-words` to skip transcription.
- **What you get:** `analysis.json`, `REPORT.md` (measured facts and the shot list), `frames/` (one still per shot) and `sheets/` (numbered contact sheets).

## 2. Read

- Read `REPORT.md`, then **look at every contact sheet**: you can't play the video, but you can read its frames.
- For a shot whose motion score is high, grab 3–4 extra frames across it to see the camera move or animation:
  `ffmpeg -ss <t> -i src -frames:v 1 -vf scale=360:-2 x.jpg`.
- For text animation or transitions, extract a few frames a tenth of a second apart around the cut.

## 3. Write EVIDENCE.md

Next to `REPORT.md`. Put every claim in one of three groups and keep the groups separate:
- **Measured:** a number from `analysis.json`, with its timestamp. Example: "shot 4 at 3.24 s, 1.07 s, soft cut".
- **Inferred:** a conclusion from frames or numbers, with the reason. Example: "the jump cuts at 3.2 and 11.2 s remove pauses (same framing, the next word starts within 0.1 s)".
- **Unknown:** what the file can't tell. Examples: the editing software, exact font names (give the closest match and its look), effect settings, the original project layers, and music track names unless they are credited.

Cover these areas:
- **Hook:** the first 3 s, covering words, shot length and visual.
- **Structure:** the beats and where they turn.
- **Pacing curve:** shots per 5 s, and where the edit speeds up or slows down.
- **Cut types:** hard, jump or flash cuts, and match cuts seen in the frames.
- **Framing:** how shots are framed and how the camera moves.
- **Typography:** captions (size, position, word-by-word or not, highlight color) and title cards.
- **Color grade:** palette, warmth, brightness, saturation.
- **Graphics and b-roll:** what kind, and how often.
- **Sound:** loudness, how the music bed sits under the voice, tempo, how many cuts land on a beat or hit, and sound-effect candidates at the loudest hits.
- **Ending:** how the video closes.

## 4. Write STYLE.md

A style sheet someone could edit from without seeing the original:
- rules with numbers (for example "cut every 1.2–1.8 s; 3 shots in the first 3 s")
- caption spec
- palette hex codes
- grade
- audio targets
- structure template

In the user's projects, map it onto the closest existing style or tools they already use.

## 5. Rebuild and compare (when asked)

- **Build:** make the user's own video in the style, using their topic and material. Never reuse the original's footage, music, graphics or script.
- **Compare:** run `analyze.py` on the rebuild, then:

```
python <skill folder>/scripts/compare.py <orig>\analysis.json <rebuild>\analysis.json
```

- **Fix:** fix the metrics flagged **FIX**, then compare the contact sheets side by side.

## Accuracy and limits

- **Cuts:** tested on a 25 s video with 16 known cuts, including 3 jump cuts. The analyzer found all 16, about 1 frame late, with no false cuts.
  - A jump cut in a talking head with almost no visual change can still be missed, so treat the count as a minimum.
  - Tune with `--cut-lo` (default 0.10; lower finds more but adds false cuts).
- **Audio:** measured, not heard. "Bed under voice" compares loudness during speech with loudness in the gaps between words. Sound-effect candidates are the loudest hits, so confirm them on the frames or ask the user.
- **Fonts:** identified by look only.
- **Other people's videos:** study the style, then make your own video with your own material. Copying footage, music or the script is not this skill's job.
