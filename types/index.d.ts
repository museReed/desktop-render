export type HudLines = readonly string[]

declare module 'claude-code' {
  interface PluginState {
    'desktop-render': { hudLines: HudLines }
  }
}
