import type { EngineInterface, ModelForkResult, Register } from 'claude-code'

import type { Clock, PingLog, Warm } from '../types'

// Cache Warmer: a countdown to when the prompt cache goes cold, plus three buttons:
// Keep warm (background pings), Compact (same as /compact), Handoff (asks the handoff mod).
// Shown as a band above the prompt and in a side pane. Replaces cache-clock.

// Set these to full paths if your PC can't find the programs on PATH
// (Windows example: C:/Users/<you>/AppData/Local/Microsoft/WindowsApps/python.exe).
const W_MKDIR = 'mkdir'
const PYTHON = 'python'

const NAME = 'cache-warmer'
const CLOCK = { plugin: 'cache-warmer', key: 'clock' } as const
const WARM = { plugin: 'cache-warmer', key: 'warm' } as const
const LOG = { plugin: 'cache-warmer', key: 'log' } as const
const BUSY = { plugin: 'cache-warmer', key: 'busy' } as const
const PANE = 'cache-warmer'

const FIVE_MIN = 5 * 60_000
const ONE_HOUR = 60 * 60_000
const BAR = 20
const BIG_BAR = 32

// Keep warm: one small background ping about 45 s before the cache would go cold.
// $.model.fork repeats the main thread's last request with one line after it, so the
// API reads the chat from cache and the cache timer starts again. Never writes the transcript.
const LEAD = 45_000
const MAX_PINGS = 30
const MAX_MS = 2 * 60 * 60_000
const MAX_FAILS = 3
const RETRY_MS = 20_000
const PING_PROMPT = 'Reply with the single word: ok'
// Turns that are not the person typing: they do not stop keep warm.
const BACKGROUND = new Set(['task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'projects-relay', 'channel', 'coordinator', 'observer', 'observer-activity', 'auto-continuation'])

const GOOD = '#16a34a'
const WARN = '#ca8a04'
const BAD = '#dc2626'
const COLD = '#2563eb'

// Module variables reset on a reload; the clock lives in $.state.
let sid = ''
let claudeDir = ''
let detected: 'unknown' | '5m' | '1h' = 'unknown'
let working = false
let pinging = false
let off = false

// ---------- helpers ----------
const short = (t: number) => `${Math.round(t / 1000)}k`

// ---------- cache tax ----------
// API list prices per million input tokens (claude-api skill, cached 2026-11-03).
// A cold chat's next message writes the whole context to the cache again (5-min or 1-hour
// write price); a warm one only reads it. Output tokens are left out: they cost the same either way.
type Rates = { name: string; read: number; write5m: number; write1h: number }
const OPUS: Rates = { name: 'Opus 5.5', read: 0.2, write5m: 5, write1h: 8 }
const FABLE: Rates = { name: 'Fable 5.2', read: 0.2, write5m: 10, write1h: 16 }
const SONNET: Rates = { name: 'Sonnet 5.5', read: 0.1, write5m: 2.5, write1h: 4 }
const HAIKU: Rates = { name: 'Haiku 5.5', read: 0.01, write5m: 0.125, write1h: 0.2 }
let model = ''
function ratesFor(m: string): Rates {
  const k = m.toLowerCase()
  if (k.includes('fable') || k.includes('mythos')) return FABLE
  if (k.includes('sonnet')) return SONNET
  if (k.includes('haiku')) return HAIKU
  return OPUS
}
const usd = (n: number) => (n >= 10 ? `$${n.toFixed(0)}` : `$${n.toFixed(2)}`)
/** What the next message's input costs: cold (re-write) and warm (read), in US dollars. */
function tax(tokens: number, ttlMs: number) {
  const r = ratesFor(model)
  const m = tokens / 1_000_000
  const revive = m * (ttlMs === ONE_HOUR ? r.write1h : r.write5m)
  const warm = m * r.read
  return { revive, warm, extra: revive - warm, name: r.name }
}
const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const ago = (ms: number) => {
  const m = Math.floor(ms / 60_000)
  return m < 1 ? 'just now' : m === 1 ? '1 min ago' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`
}
const clockTime = (ms: number) => new Date(ms).toTimeString().slice(0, 8)

function toast($: EngineInterface, text: string) {
  try {
    $.ui.toast(text)
  } catch {
    // only a hint
  }
}
function redraw($: EngineInterface) {
  try {
    $.ui.invalidate('ui.render')
  } catch {
    // the next tick redraws anyway
  }
}

async function findClaudeDir($: EngineInterface) {
  const profile = ((await $.env.get('USERPROFILE').catch(() => undefined)) ?? '').trim()
  const set = ((await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)) ?? '').trim()
  const base = (set || `${profile}/.claude`).replace(/\\/g, '/').replace(/\/+$/, '')
  claudeDir = base || $.plugin.root.replace(/\\/g, '/').split('/.claude/')[0] + '/.claude'
}

async function log($: EngineInterface, line: string) {
  try {
    const path = `${claudeDir}/mods-logs/${NAME}.log`
    const old = (await $.fs.exists(path)) ? String(await $.fs.read(path)) : ''
    const lines = old ? old.trimEnd().split('\n').slice(-200) : []
    lines.push(`${new Date(await $.clock.now()).toISOString()} ${sid.slice(0, 8)} ${line}`)
    await $.fs.write(path, `${lines.join('\n')}\n`)
  } catch {
    // the log never breaks the mod
  }
}

// The /mods switchboard: "cache-warmer": false in switches.json turns it off in every chat.
async function readSwitch($: EngineInterface) {
  try {
    const path = `${claudeDir}/mods/switches.json`
    if (!(await $.fs.exists(path))) return
    const json = JSON.parse(String(await $.fs.read(path))) as Record<string, unknown>
    const now = json[NAME] === false
    if (now === off) return
    off = now
    if (off) await stopWarm($, 'Keep warm stopped: Cache Warmer was turned off in /mods.')
    await applyBackdrop($)
    redraw($)
  } catch {
    // a broken file changes nothing
  }
}

// ---------- state ----------
async function getClock($: EngineInterface): Promise<Clock | null> {
  const { value } = await $.state.get(CLOCK)
  return value ?? null
}
async function setClock($: EngineInterface, c: Clock | null) {
  await $.state.set(CLOCK, c)
}
async function getWarm($: EngineInterface): Promise<Warm | null> {
  const { value } = await $.state.get(WARM)
  return value ?? null
}
async function setWarm($: EngineInterface, w: Warm | null) {
  await $.state.set(WARM, w)
  redraw($)
}
async function getLog($: EngineInterface): Promise<PingLog[]> {
  const { value } = await $.state.get(LOG)
  return value ?? []
}
async function getBusy($: EngineInterface): Promise<string> {
  const { value } = await $.state.get(BUSY)
  return value ?? ''
}
async function setBusy($: EngineInterface, b: string) {
  await $.state.set(BUSY, b)
  redraw($)
}
async function setNote($: EngineInterface, note: string) {
  const c = await getClock($)
  if (c) await setClock($, { ...c, note })
  redraw($)
}

function ttl(): { ttlMs: number; ttlSource: Clock['ttlSource'] } {
  if (detected === '1h') return { ttlMs: ONE_HOUR, ttlSource: 'detected' }
  if (detected === '5m') return { ttlMs: FIVE_MIN, ttlSource: 'detected' }
  return { ttlMs: FIVE_MIN, ttlSource: 'default' }
}
function lengthLabel(c: Clock) {
  if (c.ttlSource === 'detected') return `${c.ttlMs === ONE_HOUR ? '1 hour' : '5 min'} cache (from Anthropic's last reply)`
  return '5 min cache (a guess until the first reply)'
}

// Reads which cache length this chat's replies were written with.
async function detect($: EngineInterface) {
  if (!sid) return
  const r = await $.process.run([PYTHON, `${$.plugin.root}/bin/ttl.py`, sid])
  const out = r.stdout.trim()
  if (out === '5m' || out === '1h') detected = out
  else if (r.exitCode !== 0) await log($, `ttl check failed: ${r.stderr.slice(0, 200)}`)
}

// A main-chat reply just ended: the cache is warm from now.
async function restart($: EngineInterface) {
  const now = await $.clock.now()
  const { context } = await $.session.usage()
  await detect($).catch(() => undefined)
  model = await $.session.model().catch(() => model)
  await setClock($, { lastEnd: now, ...ttl(), tokens: context.tokens ?? 0, now, note: '' })
}

async function tick($: EngineInterface) {
  const c = await getClock($)
  if (!c || off || !c.lastEnd) return
  await setClock($, { ...c, now: await $.clock.now() })
}

// ---------- keep warm ----------
async function startWarm($: EngineInterface): Promise<boolean> {
  const c = await getClock($)
  if (!c || !c.lastEnd) return false
  await setWarm($, { startedAt: await $.clock.now(), pings: 0, read: 0, write: 0, cold: false, error: '', sending: false, failures: 0, retryAt: 0 })
  await log($, `keep warm on (${c.ttlMs / 1000} s cache, ${short(c.tokens)} tokens)`)
  return true
}

async function stopWarm($: EngineInterface, why: string, shout = true) {
  const w = await getWarm($)
  if (!w) return
  await setWarm($, null)
  await log($, `keep warm off after ${w.pings} pings: ${why}`)
  if (shout) toast($, why)
}

async function toggleWarm($: EngineInterface) {
  if (off) return
  if (await getWarm($)) return stopWarm($, 'Keep warm is off.')
  if (await startWarm($)) toast($, 'Keep warm is on: a small ping 45 s before the cache goes cold. Stops after 2 h, 30 pings, or when you type.')
  else toast($, "Nothing to keep warm yet: wait for Claude's first reply.")
}

async function warmTick($: EngineInterface) {
  const w = await getWarm($)
  if (!w || pinging || working) return
  if (off) return stopWarm($, 'Keep warm stopped: Cache Warmer is off.')
  const now = await $.clock.now()
  if (now - w.startedAt >= MAX_MS) return stopWarm($, 'Keep warm stopped after 2 hours.')
  if (w.pings >= MAX_PINGS) return stopWarm($, `Keep warm stopped after ${MAX_PINGS} pings.`)
  if (now < w.retryAt) return
  const c = await getClock($)
  if (!c || !c.lastEnd) return
  if (c.lastEnd + c.ttlMs - now > LEAD) return
  pinging = true
  void ping($, now).catch(async err => {
    pinging = false
    await log($, `ping failed: ${String(err)}`)
  })
}

async function ping($: EngineInterface, start: number) {
  const w0 = await getWarm($)
  if (w0) await setWarm($, { ...w0, sending: true })
  let r: ModelForkResult | null = null
  let thrown = ''
  try {
    r = await $.model.fork({ prompt: PING_PROMPT })
  } catch (err) {
    thrown = String(err)
  }
  pinging = false
  const n = (w0?.pings ?? 0) + 1
  if (r && !r.isAnswered && r.reason === 'nothing-to-fork') return stopWarm($, 'Keep warm stopped: no reply to keep warm yet.')
  const usage = r && 'usage' in r ? r.usage : null
  const read = usage?.cache_read_input_tokens ?? 0
  const write = usage?.cache_creation_input_tokens ?? 0
  const ok = r !== null && (r.isAnswered || r.reason === 'empty-reply')
  const error = ok ? '' : thrown ? 'error' : r && !r.isAnswered && r.reason === 'api-error' ? `${r.error}${r.status ? ` ${r.status}` : ''}` : r && !r.isAnswered ? r.reason : 'error'
  await log($, `ping ${n}: read ${read}, write ${write}, error ${error || 'none'}${thrown ? ` (${thrown.slice(0, 200)})` : ''}`)
  const now = await $.clock.now()
  const entries = [...(await getLog($)), { at: now, read, write, error }].slice(-50)
  await $.state.set(LOG, entries)
  const w = await getWarm($)
  if (!w) return
  if (ok) {
    await setWarm($, { ...w, pings: n, read, write, cold: write > read, error: '', sending: false, failures: 0, retryAt: 0 })
    const c = await getClock($)
    if (c) await setClock($, { ...c, lastEnd: Math.max(c.lastEnd, start), now })
  } else {
    const failures = w.failures + 1
    await setWarm($, { ...w, pings: n, error, sending: false, failures, retryAt: now + RETRY_MS })
    if (failures >= MAX_FAILS) return stopWarm($, `Keep warm stopped: ${MAX_FAILS} pings in a row failed (${error}).`)
  }
  if (n >= MAX_PINGS) await stopWarm($, `Keep warm stopped after ${MAX_PINGS} pings.`)
}

function warmLine(w: Warm, left: number): string {
  const parts = ['Keeping warm']
  if (w.sending) parts.push(`sending ping ${w.pings + 1}`)
  else if (w.pings === 0) parts.push(`first ping in ${mmss(left - LEAD)}`)
  else parts.push(`ping ${w.pings}/${MAX_PINGS}`, `next in ${mmss(left - LEAD)}`)
  if (w.error) parts.push(`last ping failed (${w.error}), retrying`)
  else if (w.pings > 0 && w.cold) parts.push(`cache had gone cold, rewrote ${short(w.write)}`)
  else if (w.pings > 0) parts.push(`last ping read ${short(w.read)} from cache`)
  return parts.join(' · ')
}

// ---------- compact + handoff ----------
async function compact($: EngineInterface) {
  if (off) return
  if (working) return toast($, 'Compact waits for the reply to finish.')
  if (await getBusy($)) return
  await stopWarm($, 'Keep warm stopped for /compact.', false)
  await setBusy($, 'Compacting…')
  const before = (await getClock($))?.tokens ?? 0
  try {
    const r = await $.session.compact()
    if ('skip' in r) {
      toast($, `Compact skipped: ${r.skip}`)
      await log($, `compact skipped: ${r.skip}`)
    } else {
      const { context } = await $.session.usage()
      const after = context.tokens ?? 0
      const c = await getClock($)
      // The compacted chat is not cached yet: the next message writes it fresh.
      if (c) await setClock($, { ...c, lastEnd: 0, tokens: after, now: await $.clock.now(), note: `Compacted ${short(before)} → ${short(after)} tokens. The cache refills on your next message.` })
      toast($, `Compacted: ${short(before)} → ${short(after)} tokens.`)
      await log($, `compacted ${before} -> ${after}`)
    }
  } catch (err) {
    await log($, `compact failed: ${String(err)}`)
    // The desktop app runs the session headless (SDK), where a mod can't compact yet.
    // Hand the person /compact instead: in the prompt box if one is drawn, else the clipboard.
    await setBusy($, '')
    await offerCompactCommand($)
    return
  }
  await setBusy($, '')
}

async function offerCompactCommand($: EngineInterface) {
  try {
    const filled = await $.prompt.fill({ text: '/compact' })
    if (filled.isFilled) {
      toast($, '/compact is in the prompt box: press Enter to compact.')
      return
    }
  } catch {
    // no prompt box here: try the clipboard
  }
  try {
    await $.ui.copy({ text: '/compact' })
    toast($, 'This app can\'t compact from a mod yet. /compact is copied: paste it (Ctrl+V) and press Enter.')
  } catch {
    toast($, "This app can't compact from a mod yet. Type /compact and press Enter.")
  }
}

async function handoff($: EngineInterface) {
  if (off) return
  await stopWarm($, 'Keep warm stopped for the handoff.', false)
  // The handoff mod picks this file up within 5 s and runs its Refresh panel.
  await $.process.run([W_MKDIR, '-p', `${claudeDir}/handoffs`])
  await $.fs.write(`${claudeDir}/handoffs/.request-${sid}`, String(await $.clock.now()))
  await log($, 'asked the handoff mod for a handoff')
  await setNote($, 'Handoff asked for: the Refresh panel opens within 5 s.')
  toast($, 'Handoff started: watch the Refresh panel.')
}

const openPane = ($: EngineInterface) => $.ui.open({ id: PANE, title: 'Cache Warmer' })

// ---------- background clock ----------
// A cache clock in the chat background's top-right corner (desktop + mobile apps).
// Green, then amber under half, red in the last minute, blue once cold.
const SCENE = 'cache-clock-bg'
let bgOn = true
let bgSet = false
const drawLogged = new Set<string>()
// /warmer bgtest: a strong full-window tint and a huge centered clock, to see if anything draws.
let bgTest = false

async function applyBackdrop($: EngineInterface) {
  try {
    if (bgOn && !off) {
      // glass: false kept the app's panels opaque over the backdrop, hiding the clock.
      // A see-through veil (opacity 0) shows it; any veil above 0 tinted the panels a shade
      // off the plain background and drew faint vertical streaks at their edges.
      const r = await $.theme.set({ backdrop: { scene: SCENE, glass: { blur: 0, opacity: 0 } } })
      await log($, `backdrop set: ${JSON.stringify(r)}`)
      bgSet = true
    } else if (bgSet) {
      await $.theme.clear()
      bgSet = false
    }
  } catch (err) {
    await log($, `backdrop failed: ${String(err)}`)
  }
}

async function toggleBackdrop($: EngineInterface) {
  bgOn = !bgOn
  await $.store.set('background', bgOn).catch(() => undefined)
  await applyBackdrop($)
  toast($, bgOn ? 'Clock shown.' : 'Clock hidden.')
  redraw($)
}

// A clock pinned to the top-right corner: a ring that empties as the cache runs down,
// with mm:ss in the middle. Nothing else is drawn; the rest is the plain background.
const R = 44
const RING = 2 * Math.PI * R
function clockSvg(share: number, color: string, label: string, tokens: string): string {
  if (bgTest) return testSvg(share, color, label)
  const arc = (Math.max(0, Math.min(1, share)) * RING).toFixed(1)
  const ring = share > 0 ? `<circle cx="0" cy="0" r="${R}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${arc} ${RING.toFixed(1)}" transform="rotate(-90)"/>` : ''
  // A square as tall as the window, centered ("xMidYMin meet"): x 880 lands just right of the
  // centered chat column, near the top, clear of side panes that cover the window's far right.
  // No base fill: the scene is clear outside the clock, so the app's own background shows
  // (a painted base never matched it exactly in either mode).
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMin meet">
<style>
.track { stroke: #000000; opacity: 0.10 }
.label { fill: #3d3d3a }
.sub { fill: #3d3d3a; opacity: 0.65 }
@media (prefers-color-scheme: dark) { .track { stroke: #ffffff; opacity: 0.14 } .label { fill: #e8e6dc } .sub { fill: #e8e6dc } }
</style>
<g transform="translate(880 120)">
<circle class="track" cx="0" cy="0" r="${R}" fill="none" stroke-width="6"/>
${ring}
<text class="label" x="0" y="3" text-anchor="middle" font-family="system-ui, sans-serif" font-size="21" font-weight="700">${label}</text>
${tokens ? `<text class="sub" x="0" y="21" text-anchor="middle" font-family="system-ui, sans-serif" font-size="${tokens.length > 6 ? 10 : 12}" font-weight="500">${tokens}</text>` : ''}
</g>
</svg>`
}

function testSvg(share: number, color: string, label: string): string {
  const big = 300
  const ring = 2 * Math.PI * big
  const arc = (Math.max(0, Math.min(1, share)) * ring).toFixed(1)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice">
<rect x="0" y="0" width="1000" height="1000" fill="#c026d3" fill-opacity="0.35"/>
<circle cx="500" cy="500" r="${big}" fill="none" stroke="${color}" stroke-width="40" stroke-dasharray="${arc} ${ring.toFixed(1)}" transform="rotate(-90 500 500)"/>
<text x="500" y="540" text-anchor="middle" font-family="system-ui, sans-serif" font-size="120" font-weight="700" fill="#111111">${label}</text>
</svg>`
}

// The band's ▾ Menu: buttons stay folded away until opened; picking one folds them again.
let menuOpen = false
function toggleMenu($: EngineInterface) {
  menuOpen = !menuOpen
  redraw($)
}
async function closeMenu($: EngineInterface, run: () => unknown) {
  menuOpen = false
  redraw($)
  await run()
}

// ---------- register ----------
export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    sid = await $.session.id()
    await findClaudeDir($)
    await readSwitch($)
    $.clock.every(3000, () => void readSwitch($).catch(() => undefined))
    $.clock.every(1000, () => {
      void tick($).catch(() => undefined)
      void warmTick($).catch(err => log($, `warm tick failed: ${String(err)}`))
    })
    await $.command.register({ name: 'warmer', description: 'Cache Warmer: open the pane. "/warmer warm" toggles keep warm, "/warmer clock" shows or hides the clock, "/warmer compact", "/warmer handoff"', argumentHint: '[warm|clock|compact|handoff]', immediate: true })
    void detect($).catch(() => undefined)
    model = await $.session.model().catch(() => model)
    bgOn = (await $.store.get('background').catch(() => undefined)) !== false
    await applyBackdrop($)
    return next(e)
  })

  // ----- background clock -----
  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if (!drawLogged.has(e.surface)) {
      drawLogged.add(e.surface)
      void log($, `backdrop asked to draw: surface ${e.surface}, scene ${String(e.props.scene)}`)
    }
    if (e.props.scene !== SCENE || (e.surface !== 'desktop' && e.surface !== 'mobile')) return next(e)
    const { Svg } = $.ui.resolve(e)
    const c = await getClock($)
    let share = 0
    let color = GOOD
    let label = '--:--'
    if (c && c.lastEnd && !off) {
      const left = c.lastEnd + c.ttlMs - c.now
      if (left > 0) {
        share = left / c.ttlMs
        color = left <= 60_000 ? BAD : share < 0.5 ? WARN : GOOD
        label = mmss(left)
      } else {
        share = 1
        color = COLD
        label = 'cold'
      }
    }
    const cold = !!c && !!c.lastEnd && !off && c.lastEnd + c.ttlMs - c.now <= 0
    const sub = c && c.tokens ? (cold ? `${short(c.tokens)} · ${usd(tax(c.tokens, c.ttlMs).revive)}` : short(c.tokens)) : ''
    return <Svg source={clockSvg(share, color, label, sub)} alt={`Cache timer: ${label}${c && c.tokens ? `, ${short(c.tokens)} tokens` : ''}`} />
  })

  on('turn.start', async ($, e, next) => {
    if (!(pinging && e.text === PING_PROMPT)) working = true
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined) {
      working = false
      if (!off) void restart($).catch(err => log($, `restart failed: ${String(err)}`))
    }
    return result
  })

  // The person typed: keep warm ends. Its own command does not count.
  on('prompt.submit', async ($, e, next) => {
    const text = e.text.trim().toLowerCase()
    if (!text.startsWith('/warmer') && text !== PING_PROMPT.toLowerCase() && !BACKGROUND.has(e.origin?.kind ?? '')) {
      void stopWarm($, 'Keep warm stopped: you sent a message.').catch(() => undefined)
    }
    return next(e)
  })

  on('command.run', { command: 'warmer' }, async ($, e) => {
    if (off) return { text: 'Cache Warmer is off. Turn it on with /mods.' }
    const arg = e.args.trim().toLowerCase()
    if (arg === 'warm') {
      await toggleWarm($)
      return { text: (await getWarm($)) ? 'Keep warm is on.' : 'Keep warm is off.' }
    }
    if (arg === 'compact') {
      void compact($)
      return { text: 'Compacting…' }
    }
    if (arg === 'bgtest') {
      bgTest = !bgTest
      if (bgTest && !bgOn) await toggleBackdrop($)
      redraw($)
      await log($, `bgtest ${bgTest ? 'on' : 'off'}`)
      return { text: bgTest ? 'Background test on: the whole chat background should turn purple with a big clock. /warmer bgtest again to stop.' : 'Background test off.' }
    }
    if (arg === 'clock' || arg === 'bg' || arg === 'background') {
      await toggleBackdrop($)
      return { text: bgOn ? 'Clock shown.' : 'Clock hidden.' }
    }
    if (arg === 'handoff') {
      await handoff($)
      return { text: 'Handoff asked for.' }
    }
    await openPane($)
    return { text: 'Cache Warmer pane opened.' }
  })

  // ----- band above the prompt -----
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (off || e.props.isWorking || e.props.hasSurvey || working) return next(e)
    const c = await getClock($)
    if (!c) return next(e)
    const rest = await next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const w = await getWarm($)
    const busy = await getBusy($)
    const left = c.lastEnd ? c.lastEnd + c.ttlMs - c.now : 0
    // The menu's side-pane button shows or hides the Cache Warmer pane.
    const paneShown = (await $.ui.panes().catch(() => [])).some(p => p.id === PANE && p.isShown)

    let status
    if (busy) status = <Text color={WARN}>⟳ {busy}</Text>
    else if (!c.lastEnd) status = <Text dimColor>◌ {c.note || 'Cache empty'}</Text>
    else if (left > 0) {
      const share = left / c.ttlMs
      const filled = Math.max(1, Math.round(share * BAR))
      const color = left <= 60_000 ? BAD : share < 0.5 ? WARN : GOOD
      status = (
        <Text>
          <Text color={color}>◷ </Text>
          <Text bold color={color}>{mmss(left)}</Text>
          <Text> </Text>
          <Text color={color}>{'━'.repeat(filled)}</Text>
          <Text dimColor>{'━'.repeat(BAR - filled)}</Text>
          <Text dimColor> {short(c.tokens)}</Text>
          {w ? <Text color={w.error ? BAD : COLD}> · warming</Text> : null}
        </Text>
      )
    } else {
      status = (
        <Text>
          <Text color={COLD}>❄ Cold</Text>
          <Text dimColor> {ago(-left)} · revive ≈ {usd(tax(c.tokens, c.ttlMs).revive)} ({short(c.tokens)}, warm {usd(tax(c.tokens, c.ttlMs).warm)})</Text>
          {w ? <Text color={COLD}> · warming</Text> : null}
        </Text>
      )
    }

    return (
      <Box flexDirection="column">
        {rest}
        <Box flexDirection="row" alignItems="center" justifyContent="space-between" gap={1}>
          {status}
          <Button key="menu" label={menuOpen ? '▴ Close' : '▾ Menu'} onPress={() => toggleMenu($)} />
        </Box>
        {menuOpen ? (
          <Box flexDirection="row" flexWrap="wrap" gap={1} marginTop={1} justifyContent="flex-start">
            <Button key="warm" label={w ? 'Stop keeping warm' : 'Keep warm'} onPress={() => closeMenu($, () => toggleWarm($))} />
            <Button key="compact" label="Compact" onPress={() => closeMenu($, () => compact($))} />
            <Button key="handoff" label="Handoff" onPress={() => closeMenu($, () => handoff($))} />
            <Button key="bg" label={bgOn ? 'Hide clock' : 'Show clock'} onPress={() => closeMenu($, () => toggleBackdrop($))} />
            <Button key="pane" label={paneShown ? 'Hide side pane' : 'Show side pane'} onPress={() => closeMenu($, () => (paneShown ? $.ui.close({ id: PANE }) : openPane($)))} />
          </Box>
        ) : null}
      </Box>
    )
  })

  // ----- side pane -----
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    if (off) return <Text dimColor>Cache Warmer is off. Turn it on with /mods.</Text>
    const c = await getClock($)
    const w = await getWarm($)
    const busy = await getBusy($)
    const pings = await getLog($)
    if (!c) return <Text dimColor>Waiting for Claude's first reply…</Text>
    const left = c.lastEnd ? c.lastEnd + c.ttlMs - c.now : 0
    const share = c.lastEnd ? Math.max(0, left / c.ttlMs) : 0
    const color = !c.lastEnd ? COLD : left <= 0 ? COLD : left <= 60_000 ? BAD : share < 0.5 ? WARN : GOOD
    // The bar fits the pane's width so it stays on one line however narrow the pane gets.
    const barLen = Math.max(4, Math.min(BIG_BAR, (e.viewport?.columns ?? BIG_BAR + 2) - 2))
    const filled = Math.round(share * barLen)
    const headline = busy ? busy : !c.lastEnd ? 'Cache empty' : left > 0 ? `Warm · ${mmss(left)} left` : `Cold since ${ago(-left)}`

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Text bold color={color}>{headline}</Text>
          <Text wrap="clip" maxLines={1}>
            <Text color={color}>{'█'.repeat(filled)}</Text>
            <Text dimColor>{'░'.repeat(barLen - filled)}</Text>
          </Text>
          <Text dimColor>{lengthLabel(c)}</Text>
          <Text dimColor>
            {short(c.tokens)} tokens in context · next message's input ≈ {usd(left > 0 ? tax(c.tokens, c.ttlMs).warm : tax(c.tokens, c.ttlMs).revive)}
          </Text>
          {c.lastEnd && left <= 0 ? (
            <Text color={BAD}>
              Cache tax: reviving costs ≈ {usd(tax(c.tokens, c.ttlMs).revive)}, {usd(tax(c.tokens, c.ttlMs).extra)} more than a warm reply ({tax(c.tokens, c.ttlMs).name}, API prices)
            </Text>
          ) : c.lastEnd ? (
            <Text dimColor>
              If it goes cold: ≈ {usd(tax(c.tokens, c.ttlMs).revive)} to revive ({tax(c.tokens, c.ttlMs).name}, API prices)
            </Text>
          ) : null}
          {c.note ? <Text color={WARN}>{c.note}</Text> : null}
        </Box>

        <Box flexDirection="column">
          <Box flexDirection="row" gap={1}>
            <Button key="p-warm" variant={w ? undefined : 'primary'} label={w ? 'Stop keeping warm' : 'Keep session warm'} onPress={() => toggleWarm($)} />
            <Button key="p-compact" label="/compact" onPress={() => compact($)} />
            <Button key="p-handoff" label="Handoff" onPress={() => handoff($)} />
          </Box>
          {w ? <Text color={w.error ? BAD : COLD}>{warmLine(w, left)}</Text> : <Text dimColor>Keep warm: 1 ping 45 s before cold · stops after 2 h, 30 pings, or when you type.</Text>}
        </Box>

        {pings.length > 0 ? (
          <Box flexDirection="column">
            <Text bold>Pings</Text>
            {pings.slice(-8).reverse().map(p => (
              <Text key={String(p.at)} color={p.error ? BAD : undefined} dimColor={!p.error}>
                {clockTime(p.at)} {p.error ? `failed: ${p.error}` : p.write > p.read ? `rewrote ${short(p.write)} (was cold)` : `read ${short(p.read)} from cache`}
              </Text>
            ))}
          </Box>
        ) : null}
      </Box>
    )
  })
}
