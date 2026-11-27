export type ModelSeen = { model: string; effort: string | null }

declare module 'claude-code' {
  interface PluginState {
    'model-band': { seen: ModelSeen | null }
  }
}
