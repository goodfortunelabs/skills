export type Clock = {
  /** When the last main-chat reply ended, in ms. 0 before the first reply. */
  lastEnd: number
  /** How long the cache stays warm after a reply, in ms. */
  ttlMs: number
  /** detected: read from this chat's log. default: 5 min guess. */
  ttlSource: 'detected' | 'default'
  /** Context tokens the next message re-sends. */
  tokens: number
  /** The last tick, in ms, so drawings redraw every second. */
  now: number
  /** A short line after a button press. */
  note: string
}

export type Warm = {
  startedAt: number
  pings: number
  read: number
  write: number
  cold: boolean
  error: string
  sending: boolean
  failures: number
  retryAt: number
}

export type PingLog = { at: number; read: number; write: number; error: string }

declare module 'claude-code' {
  interface PluginState {
    'cache-warmer': { clock: Clock | null; warm: Warm | null; log: PingLog[]; busy: string }
  }
}
