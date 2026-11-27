export type ModInfo = { name: string; provenance: string; version: string; tier: string }

declare module 'claude-code' {
  interface PluginState {
    switchboard: {
      mods: Shaped<Record<string, ModInfo>>
      off: Shaped<string[]>
      hidden: Shaped<string[]>
      note: string
    }
  }
}
