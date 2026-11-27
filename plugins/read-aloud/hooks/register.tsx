import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

// Reads each finished reply of THIS session aloud (turn it on or off per session).
// Voice: edge-tts Andrew, played with ffplay; Windows' built-in voice when offline.

// Set to the full path of python.exe if your PC can't find python on PATH.
const PY = 'python'
const VOICES: Record<string, string> = {
  andrew: 'en-US-AndrewNeural',
  ava: 'en-US-AvaNeural',
  brian: 'en-US-BrianNeural',
  emma: 'en-US-EmmaNeural',
}

const onAtom = atom({ plugin: 'read-aloud', key: 'on' } as const, true)
const voiceAtom = atom({ plugin: 'read-aloud', key: 'voice' } as const, 'en-US-AndrewNeural')

function script($: any): string {
  return `${$.plugin.root}/scripts/speak.py`
}

async function speak($: any, text: string): Promise<void> {
  const voice = await read($, voiceAtom)
  await $.process.run([PY, script($), 'say', voice, '+0%'], { stdin: text, timeoutMs: 20000 }).catch(() => undefined)
}

async function hush($: any): Promise<void> {
  await $.process.run([PY, script($), 'stop'], { timeoutMs: 10000 }).catch(() => undefined)
}

function statusLine(on: boolean, voice: string): string | undefined {
  const name = Object.keys(VOICES).find(k => VOICES[k] === voice) ?? voice
  return on ? `🔊 Read aloud: ${name}` : undefined
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'speak', description: 'Read replies aloud: /speak on, off, stop, or a voice (andrew, ava, brian, emma)' })
    await $.command.register({ name: 'hush', description: 'Stop reading the current reply aloud' })
    // User turned voice off on 2026-11-20: start (and reload) muted; /speak on turns it back on.
    await update($, onAtom, () => false)
    $.ui.status(statusLine(false, await read($, voiceAtom)))
    return next(e)
  })

  on('command.run', { command: 'hush' }, async $ => {
    await hush($)
    return { text: 'Stopped reading.' }
  })

  on('command.run', { command: 'speak' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'stop') {
      await hush($)
      return { text: 'Stopped reading.' }
    }
    const picked = VOICES[arg]
    if (picked !== undefined) {
      await update($, voiceAtom, () => picked)
      await update($, onAtom, () => true)
      $.ui.status(statusLine(true, picked))
      return { text: `Reading aloud with ${arg}.` }
    }
    const next = arg === 'on' ? true : arg === 'off' ? false : !(await read($, onAtom))
    await update($, onAtom, () => next)
    if (!next) await hush($)
    $.ui.status(statusLine(next, await read($, voiceAtom)))
    return { text: next ? 'Read aloud is on.' : 'Read aloud is off.' }
  })

  // A new message from you stops any reading still going.
  on('prompt.submit', async ($, e, next) => {
    void hush($)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId === undefined && e.reason === 'answer' && e.answer.trim() !== '' && (await read($, onAtom))) {
      void speak($, e.answer)
    }
    return done
  })
}
