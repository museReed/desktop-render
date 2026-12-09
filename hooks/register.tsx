import type { EngineInterface, PluginOptions, Register, RenderSurface } from 'claude-code'

import { splitBlocks } from './blocks'
import type { AlertKind, Block } from './blocks'
import { chartOf } from './charts'
import { canCopyPng, copyPng, copyText } from './clip'
import type { Platform } from './clip'
import { DEMO, FEATURES, describeFeatures, featuresOf, parseToggle } from './features'
import type { Features } from './features'
import { figureSvg } from './figure'
import { registerHud, startHud } from './hud'
import { parseInline, plainText } from './inline'

// 只在桌面 app 接手回覆的畫法（終端機照原樣）。
// 一段回覆裡沒有要接手的區塊時，完全不接手，照 app 原本的樣子畫。
//
// 不超出版面的做法：
// - 圖是 SVG，只給自然大小，桌面 app 會把它縮到可用寬度以內。
// - 提示框是寬度 100% 的 Box，文字自動換行。
// - 表格的欄寬用百分比（依內容長短分配），儲存格文字自動換行，不會把版面撐開。
// - figure 文字圖也畫成 SVG（逐格擺字、框線畫成線段），一樣會縮到可用寬度以內。

const COMMAND = 'desktop-render'

const ALERTS: Record<AlertKind, { title: string; icon: string; color: string }> = {
  note: { title: 'Note', icon: 'ℹ', color: '#4e9af1' },
  tip: { title: 'Tip', icon: '✓', color: '#2fbf71' },
  important: { title: 'Important', icon: '!', color: '#a46ef0' },
  warning: { title: 'Warning', icon: '⚠', color: '#f5a524' },
  caution: { title: 'Caution', icon: '✕', color: '#e5484d' },
}

// session.start 時讀一次，決定要不要顯示「複製 PNG」。
let platform: Platform = 'unknown'

// 依每欄內容的長度分配欄寬（百分比），每欄至少 8%。
function columnWidths(header: string[], rows: string[][]) {
  const weights = header.map((title, column) => {
    const longest = Math.max(plainText(title).length, ...rows.map(row => plainText(row[column] ?? '').length))

    return Math.min(Math.max(longest, 4), 40)
  })
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const raw = weights.map(weight => Math.max(8, (weight / total) * 100))
  const scale = 100 / raw.reduce((sum, value) => sum + value, 0)

  // 百分比只接受整數：先取整，最後一欄補足到 100。
  const whole = raw.map(value => Math.floor(value * scale))
  const rest = 100 - whole.reduce((sum, value) => sum + value, 0)
  whole[whole.length - 1] = (whole[whole.length - 1] ?? 0) + rest

  return whole.map(value => `${value}%`)
}

function shorten(text: string) {
  const flat = text.replace(/\s+/g, ' ').trim()

  return flat.length > 24 ? `${flat.slice(0, 24)}…` : flat
}

// 這個區塊要不要自己畫：要看功能開關，mermaid 還要看得懂。
function isOwnBlock(block: Block, features: Features) {
  switch (block.kind) {
    case 'alert':
      return features.alerts
    case 'table':
      return features.tables
    case 'figure':
      return features.figures
    case 'mermaid':
      return features.charts && chartOf(block.source) !== null
    default:
      return false
  }
}

// 桌面 app 的元件組（有 Svg 和 Markdown 的那一組）。
type DesktopParts = Extract<ReturnType<EngineInterface['ui']['resolve']>, { Svg: unknown; Markdown: unknown }>

// 回覆和 /desktop-render 的範例共用的畫法。
function drawBlocks($: EngineInterface, parts: DesktopParts, surface: RenderSurface, blocks: Block[], features: Features) {
  const { Box, Text, Markdown, Svg, Button } = parts
  const png = features.copyButtons && canCopyPng(platform)

  // 每個區塊下面一排小按鈕，靠右、平常淡淡的，滑過去才變亮。
  const actions = (key: string, items: { label: string; press: () => Promise<void> }[]) =>
    features.copyButtons ? (
      <Box key={`${key}-actions`} flexDirection="row" justifyContent="flex-end" gap="xs" width="100%">
        {items.map((item, at) => (
          <Button key={`${key}-action-${at}`} label={item.label} plain dimColor onPress={() => item.press()} />
        ))}
      </Box>
    ) : null

  const pngAction = (svg: string) => (png ? [{ label: '🖼 複製 PNG', press: () => copyPng($, svg, platform) }] : [])

  return (
    <Box flexDirection="column" gap="sm" width="100%">
      {blocks.map((block, index) => {
        const key = `block-${index}`

        if (block.kind === 'md') {
          return <Markdown key={key} text={block.text} />
        }

        if (!isOwnBlock(block, features)) {
          return <Markdown key={key} text={block.raw} />
        }

        if (block.kind === 'alert') {
          const look = ALERTS[block.alert]

          return (
            <Box key={key} flexDirection="column" width="100%" borderStyle="round" borderColor={look.color} paddingX="sm" paddingY="xs" gap="xs">
              <Text color={look.color} bold>
                {`${look.icon} ${look.title}`}
              </Text>
              {block.body.trim() === '' ? null : <Markdown text={block.body} />}
              {actions(key, [{ label: '📋 複製', press: () => copyText($, block.body, surface, '提示內容') }])}
            </Box>
          )
        }

        if (block.kind === 'table') {
          const widths = columnWidths(block.header, block.rows)
          const cell = (text: string, row: number, column: number, isHeader: boolean) => {
            const copy = plainText(text)

            return (
              <Box key={`${key}-cell-${row}-${column}`} width={widths[column]} paddingX="xs" paddingY="xs">
                {copy.trim() === '' ? (
                  <Text> </Text>
                ) : (
                  <Button key={`${key}-cell-${row}-${column}-copy`} plain onPress={() => copyText($, copy, surface, `：${shorten(copy)}`)}>
                    {parseInline(text).map((part, at) => (
                      <Text
                        key={`${key}-${row}-${column}-${at}`}
                        bold={isHeader || part.bold}
                        italic={part.italic}
                        strikethrough={part.strike}
                        underline={part.link}
                        color={part.code || part.link ? 'suggestion' : undefined}
                        mono={part.code}
                      >
                        {part.text}
                      </Text>
                    ))}
                  </Button>
                )}
              </Box>
            )
          }

          return (
            <Box key={key} flexDirection="column" width="100%">
              <Box flexDirection="column" width="100%" borderStyle="round" borderDimColor>
                <Box flexDirection="row" width="100%" backgroundColor="#8b919a22">
                  {block.header.map((title, column) => cell(title, 0, column, true))}
                </Box>
                {block.rows.map((cells, row) => (
                  <Box key={`${key}-row-${row}`} flexDirection="row" width="100%" backgroundColor={row % 2 === 1 ? '#8b919a10' : undefined}>
                    {cells.map((text, column) => cell(text, row + 1, column, false))}
                  </Box>
                ))}
              </Box>
              {actions(key, [{ label: '📋 複製表格', press: () => copyText($, block.raw, surface, '表格') }])}
            </Box>
          )
        }

        if (block.kind === 'figure') {
          const figure = figureSvg(block.source)

          return (
            <Box key={key} flexDirection="column" width="100%">
              <Svg source={figure.svg} alt={figure.alt} />
              {actions(key, [{ label: '📋 複製文字', press: () => copyText($, figure.alt, surface, '文字圖') }, ...pngAction(figure.svg)])}
            </Box>
          )
        }

        const chart = chartOf(block.source)

        return chart === null ? (
          <Markdown key={key} text={block.raw} />
        ) : (
          <Box key={key} flexDirection="column" width="100%">
            <Svg source={chart.svg} alt={chart.alt} />
            {actions(key, [{ label: '📋 複製 mermaid', press: () => copyText($, block.raw, surface, ' mermaid 原始碼') }, ...pngAction(chart.svg)])}
          </Box>
        )
      })}
    </Box>
  )
}

async function knowPlatform($: EngineInterface) {
  if (platform !== 'unknown') {
    return
  }

  try {
    platform = (await $.session.info()).platform ?? 'unknown'
  } catch {
    // 讀不到就當作不知道：只是不顯示「複製 PNG」。
  }
}

async function setFeature($: EngineInterface, key: string, value: boolean) {
  await $.config.set({ key: `${COMMAND}.${key}`, value })
}

export const register: Register = (on, options: PluginOptions) => {
  const features = featuresOf(options)

  // 輸入框上方的 claude-hud 橫帶。
  registerHud(on, options)

  on('session.start', async ($, e, next) => {
    const result = await next(e)

    await knowPlatform($)
    startHud($, options)
    await $.command.register({
      name: 'desktop-render',
      description: 'Show examples and turn desktop-render features on or off (status, on <feature>, off <feature>)',
      argumentHint: '[status | on <feature> | off <feature>]',
    })

    return result
  })

  // /desktop-render：沒有參數時放範例；on、off 切換功能；status 列出目前的開關。
  on('command.run', { command: 'desktop-render' }, async ($, e) => {
    const toggle = parseToggle(e.args)

    if (toggle === 'invalid') {
      return { text: `看不懂這個參數。用法：/desktop-render [status | on <功能> | off <功能>]\n功能：${FEATURES.map(item => item.key).join('、')}`, isTextDisplayOnly: true }
    }

    if (toggle !== null) {
      await setFeature($, toggle.key, toggle.value)

      return { text: `已${toggle.value ? '打開' : '關掉'} ${toggle.key}。`, isTextDisplayOnly: true }
    }

    if (e.args.trim() === 'status') {
      return { text: describeFeatures(features), isTextDisplayOnly: true }
    }

    return { text: DEMO, isTextDisplayOnly: true }
  })

  // 指令的輸出在桌面 app 上：上面一排功能開關，下面是範例。
  on('ui.render', { component: 'CommandOutput', props: { command: 'desktop-render' } }, async ($, e, next) => {
    if (e.surface !== 'desktop' || e.props.text !== DEMO) {
      return next(e)
    }

    await knowPlatform($)

    const { Box, Text, Button } = $.ui.resolve(e)

    return (
      <Box flexDirection="column" gap="sm" width="100%">
        <Text bold>desktop-render 功能開關（按一下切換）</Text>
        <Box flexDirection="row" gap="xs" width="100%" flexWrap="wrap">
          {FEATURES.map(item => (
            <Button
              key={`toggle-${item.key}`}
              label={`${features[item.key] ? '●' : '○'} ${item.label}`}
              variant={features[item.key] ? 'primary' : 'secondary'}
              onPress={() => setFeature($, item.key, !features[item.key])}
            />
          ))}
        </Box>
        {drawBlocks($, $.ui.resolve(e), e.surface, splitBlocks(DEMO), features)}
      </Box>
    )
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (!features.enabled || e.surface !== 'desktop' || e.props.isSummary === true) {
      return next(e)
    }

    const blocks = splitBlocks(e.props.text)

    if (!blocks.some(block => isOwnBlock(block, features))) {
      return next(e)
    }

    await knowPlatform($)

    return drawBlocks($, $.ui.resolve(e), e.surface, blocks, features)
  })
}
