---
name: realistic-ai-prompting
description: Write image and video-generation prompts that look filmed, not AI-made (no "AI slop"). Use whenever writing or fixing a prompt for an image model (GPT Image, Nano Banana, Flux, Midjourney, Kling image) or a video model (Seedance, Kling, Veo, Higgsfield, Runway), planning an AI-video shot, or when the user says results look plastic, fake, too perfect or "like AI". Covers the image-then-video pipeline, the CTLT image framework, camera-angle picks, the character + camera motion prompt, negative cues, and the cheap-test-then-upscale credit routine.
---

# Realistic AI prompting

Source: "How I Make Realistic AI Videos that go viral" (Digital Income Project, youtube.com/watch?v=E3BG9eFYHo0, ingested Nov 27 2026). The video is a Higgsfield promo; its model rankings are the creator's opinion, not measured. The prompting method is the useful part.

## Core idea

Don't describe the scene. **Direct the person filming it.** A realistic prompt says who holds the camera, where they stand, what light exists in the place, and what goes wrong in the shot. Quality words ("4K, ultra realistic, 8k, masterpiece, cinematic lighting, highly detailed") do nothing for realism and are the signature of slop. Delete them.

The three slop tells to design against:

| Tell | Slop | Realism |
|---|---|---|
| Skin | plastic, airbrushed, symmetric | pores, texture, blemishes, uneven tone |
| Framing | centered, perfect, subject posing | cinematic or accidental framing, subject off-axis |
| Lighting | even, shadowless, no source | a nameable source you can point to, real shadows |

## Pipeline (always two steps)

1. **Image model makes the look** (start frame). Never go straight text-to-video for realism.
2. **Video model brings it to life** from that start frame, with a motion prompt.

Images cost cents, video costs a lot. So:
- Run the same image prompt through 2–4 image models; models differ a lot by training data. Pick the best frame.
- Video: test at the lowest resolution (480p), fix the prompt, then regenerate at 1080p (or upscale) only once it's right.
- Video model picks per the video (opinion, Nov 2026): Seedance 2.5 for realism; Kling for longer multi-shot clips; Kling 4.0 and Google Omni Flash also good. Image models shown: GPT Image 2, Nano Banana Pro.
- In this workspace, paid generation rules still apply: Seedance MCP = `seedance_estimate` then ask before every paid clip; Higgsfield/Kling/ElevenLabs = state the cost and ask first.

## Step 1: image prompt — CTLT

Write four labeled parts. Labels can stay in the prompt (the video's own prompts keep them).

- **C — Camera.** Who is filming, on what device/lens, from where. "Tourist's iPhone at arm's length", "paparazzi long lens from across the street", "security cam high in the corner", "35mm film point-and-shoot, flash on".
- **T — Tone.** What's happening and how it should feel. Decide: **does the subject know they're being filmed?** For realism, usually not — they're busy with something else, looking off-camera.
- **L — Lighting.** Name the actual source, never "nice/cinematic lighting". "Low sunset through the side window", "flickering gas-station fluorescent", "one desk lamp + monitor glow", "phone flash going off", "overcast noon, no direct sun".
- **T — Texture.** The imperfections: film grain, motion blur, fisheye, smudge on the lens, someone walking past in the foreground, clutter in the scene (energy-drink cans, stained mug), skin pores, flyaway hair.

Then pick one **camera angle** (below) and put it in C.

### Camera angles (pick one per shot)

| Angle | Use it for |
|---|---|
| Long-lens compression | voyeur/paparazzi feel, background stacked close behind subject |
| Handheld | documentary, urgency, "someone was there" |
| POV | viewer is the character; hands in frame |
| Low angle | power, menace, scale |
| Negative space | loneliness, isolation; subject small in a big frame |
| Silhouette | mystery, backlit drama, hides AI faces |
| Rack focus | shift attention foreground → background |
| Wide angle | establish place, distort near objects |
| Dutch angle | unease, something's wrong |
| Medium shot | neutral, conversation, waist-up |

## Step 2: video prompt — Character + Camera

Treat the image as the start frame. Two motions, both required; most people forget the camera.

```
CHARACTER: [who] is [doing what], says "[line]", looks at [where].
CAMERA: [shot size], [push-in / orbit / handheld / locked off / zoom], [speed].
```

Camera move options: locked off (still), slow push-in, pull-out, orbit around subject, handheld micro-shake, running handheld (chase/subway), whip pan. Almost every film shot moves a little — default to a slight handheld or slow push-in, not dead still.

## Negative cues

Tell the model what you don't want. Use the model's negative-prompt field if it has one; otherwise add an "Avoid:" line. Standard set: oversaturation, perfect symmetry, airbrushed/plastic skin, studio lighting, subject posing for camera, centered framing, glossy CGI look, text/watermarks.

## Worked example (from the video, verbatim)

Slop image prompt:
> beautiful woman in a cafe, cinematic lighting, ultra realistic, 8k, highly detailed, masterpiece. She smiles at the camera and sips her latte.

Realism prompts:
> CAMERA: over-the-shoulder, handheld, slow push-in. TONE: 2am, he has no idea anyone's watching. LIGHTING: one desk lamp + monitor glow. TEXTURE: grain, energy-drink cans, stained mug.

> CHARACTER: his eye is shut, then snaps open, pupil tightening, a tiny flinch. CAMERA: extreme close-up, slow handheld push-in, tighter on the iris.

Note what changed: no quality words, a named light source, the subject unaware of the camera, physical mess in frame, a precise micro-action, and a camera move.

## Procedure when asked for a prompt

1. Ask (or infer) the subject, the place, the mood, and the target model. Don't stall on it — pick sensible defaults and say what you picked.
2. Write the CTLT image prompt + one camera angle + an Avoid line.
3. Write the Character + Camera motion prompt for the video step.
4. Run the **slop check** on your own prompt before handing it over:
   - [ ] No "4K/8k/ultra realistic/masterpiece/highly detailed/cinematic lighting/beautiful".
   - [ ] Light source is a physical thing in the scene.
   - [ ] Camera has an operator, device/lens and position.
   - [ ] Subject awareness is decided (default: unaware, looking off-camera).
   - [ ] At least two texture imperfections.
   - [ ] Video prompt has both CHARACTER and CAMERA lines; camera moves.
5. Give the cost routine: 2–4 image models → best frame → 480p video test → fix → 1080p.
6. For multi-shot pieces: one start frame + one motion prompt per shot; stitch in the editor. Keep the character description identical across shots (or use the model's reference/character feature) so the person doesn't drift.
