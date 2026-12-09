// 功能開關（plugin.json 的 userConfig）和 /desktop-render 指令用的範例。

export type FeatureKey = 'enabled' | 'tables' | 'alerts' | 'figures' | 'charts' | 'copyButtons'
export type Features = Record<FeatureKey, boolean>

export const FEATURES: readonly { key: FeatureKey; label: string }[] = [
  { key: 'enabled', label: '整體' },
  { key: 'tables', label: '表格' },
  { key: 'alerts', label: '提示框' },
  { key: 'figures', label: 'figure 文字圖' },
  { key: 'charts', label: 'mermaid 圖' },
  { key: 'copyButtons', label: '複製按鈕' },
]

export function featuresOf(options: Readonly<Record<string, unknown>>): Features {
  const on = (key: FeatureKey) => options[key] !== false

  return {
    enabled: on('enabled'),
    tables: on('tables'),
    alerts: on('alerts'),
    figures: on('figures'),
    charts: on('charts'),
    copyButtons: on('copyButtons'),
  }
}

// 「on tables」「off copyButtons」→ { key, value }；空字串、status 回 null；其他回 invalid。
export function parseToggle(args: string): { key: FeatureKey; value: boolean } | null | 'invalid' {
  const words = args.trim().split(/\s+/).filter(word => word !== '')

  if (words.length === 0 || (words.length === 1 && words[0] === 'status')) {
    return null
  }

  const [verb, name] = words
  const found = FEATURES.find(item => item.key.toLowerCase() === (name ?? '').toLowerCase())

  if (words.length !== 2 || (verb !== 'on' && verb !== 'off') || found === undefined) {
    return 'invalid'
  }

  return { key: found.key, value: verb === 'on' }
}

export function describeFeatures(features: Features) {
  return FEATURES.map(item => `${features[item.key] ? '●' : '○'} ${item.key}（${item.label}）：${features[item.key] ? 'on' : 'off'}`).join('\n')
}

export const DEMO = [
  '> [!TIP]',
  '> 這是 desktop-render 的範例。點表格的儲存格會複製那一格的文字。',
  '',
  '| 區塊 | 寫法 | 按鈕 |',
  '|---|---|---|',
  '| **提示框** | `> [!NOTE]` | 複製 |',
  '| **表格** | markdown 表格 | 點儲存格複製、複製表格 |',
  '| **figure** | `figure` 程式碼區塊 | 複製文字、複製 PNG |',
  '| **mermaid** | `mermaid` 程式碼區塊 | 複製 mermaid、複製 PNG |',
  '',
  '```mermaid',
  'pie title 範例圓餅圖',
  '    "表格" : 40',
  '    "流程圖" : 35',
  '    "提示框" : 25',
  '```',
  '',
  '```mermaid',
  'flowchart LR',
  '    A[回覆] --> B{有特別的區塊?}',
  '    B -->|有| C[desktop-render 來畫]',
  '    B -->|沒有| D[app 原本的畫法]',
  '```',
  '',
  '```figure',
  '┌──────────┐     ┌────────────┐',
  '│ {accent:複製 PNG} │ ──► │ {ok:貼到聊天室} │',
  '└──────────┘     └────────────┘',
  '```',
].join('\n')
