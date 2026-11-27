export type Voice = string

declare module 'claude-code' {
  interface PluginState {
    'read-aloud': { on: boolean; voice: Voice }
  }
}
