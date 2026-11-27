# goodfortunelabs skills

Claude Code skills and mods, installable on any computer with two commands.

## Install

In Claude Code:

```
/plugin marketplace add goodfortunelabs/skills
/plugin install goodfortune-skills@goodfortunelabs
```

Install a mod the same way, e.g. `/plugin install switchboard@goodfortunelabs`.
Get updates later with `/plugin marketplace update goodfortunelabs`.

While this repo is private, you need a GitHub account with access to it, signed in on that computer (for example with `gh auth login` or Git Credential Manager).

## What's in it

**Skills** (plugin `goodfortune-skills`)

| Skill | What it does | Needs |
|---|---|---|
| video-reverse | Measures a video's edit (cuts, pacing, color, loudness, music, words) and writes an evidence report + reusable STYLE.md | ffmpeg, Python with numpy; yt-dlp + faster-whisper for URLs/transcripts |
| kali | Drives Kali Linux (WSL, or a VirtualBox VM) from chat, with safe-target rules | Kali in WSL; values in the skill describe the original PC, adjust them |
| credits | Checks Higgsfield and ElevenLabs credits, expiry and rollover | Accounts on those services |
| realistic-ai-prompting | Writes image/video-generation prompts that look filmed, not AI-made | — |

**Mods** (Claude desktop app mods with a hooks module)

| Mod | What it does |
|---|---|
| cache-warmer | Countdown until the prompt cache goes cold, with Keep warm / Compact / Handoff buttons (Handoff uses the `handoff` mod below) |
| helper-desk | To-do band above the prompt and a pane with a live card per subagent |
| switchboard | `/mods`: switch mods on/off mid-chat, hide their bands |
| model-band | Colored model + effort label above the prompt |
| read-aloud | Reads replies aloud with edge-tts (`pip install edge-tts`, ffplay from ffmpeg) |

The mods call `python`. If your PC can't find it on PATH, set the full path at the top of the mod's `hooks/register.tsx`.

## Other people's skills I use

Not copied here: install them from their authors so you get their license and updates.

| Skill | Install |
|---|---|
| adhd | `npx skills add UditAkhourii/adhd` |
| animation-principles | `npx skills add dylantarre/animation-principles` |
| design-dna | `npx skills add zanwei/design-dna` |
| diagram-design | `/plugin marketplace add cathrynlavery/diagram-design` |
| gsap-* (8 skills) | `/plugin marketplace add greensock/gsap-skills` |
| hallmark | `npx skills add nutlope/hallmark` |
| hyperframes, hyperframes-cli, hyperframes-registry | `npx skills add heygen-com/hyperframes` |
| motion-design | `npx skills add LottieFiles/motion-design-skill` |
| motionmaxxing | https://github.com/Tejashmakwana/motionmaxxing |
| pixelfx | https://github.com/patch-gg/pixelfx |
| ponytail (6 skills) | https://github.com/DietrichGebert/ponytail |
| taste-skill | https://github.com/Leonxlnx/taste-skill |
| ui-ux-pro-max | `npx skills add https://github.com/nextlevelbuilder/ui-ux-pro-max-skill` |
| Token-saving mods (cache-clock, handoff, efficient-browser-use, model-router) | `/plugin marketplace add gaesyeah/claude-token-saving-mods` |

Read a skill before installing it: skills can run code on your computer.
