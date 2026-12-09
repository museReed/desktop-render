import { expect, test } from 'claude-code/testing'

const REPLY = [
  '開頭的一段文字。',
  '',
  '> [!WARNING]',
  '> 磁碟快滿了',
  '',
  '```mermaid',
  'pie title 一星期用量',
  '    "已用" : 48',
  '    "剩餘" : 52',
  '```',
  '',
  '```figure',
  '┌────┐',
  '│{warn:滿}│',
  '└────┘',
  '```',
  '',
  '```mermaid',
  'flowchart LR',
  '  A[開始] --> B{判斷}',
  '```',
  '',
  '```mermaid',
  'sequenceDiagram',
  '  A->>B: hi',
  '```',
].join('\n')

const message = (text: string) =>
  ({
    plugin: 'desktop-render',
    component: 'AssistantMessage',
    props: { text, isFirstOfReply: true },
  }) as const

test('desktop draws the alert, the pie, the figure and the flowchart, and leaves a sequence diagram as text', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>engine</Text>
  })

  const ui = await $.ui.mount({ ...message(REPLY), surface: 'desktop' })

  expect((await ui.find({ type: 'Text', text: /Warning/ }))?.text).toContain('Warning')
  const alts = (await ui.findAll({ type: 'Svg' })).map(svg => String(svg.props.alt))
  expect(alts).toHaveLength(3)
  expect(alts[0]).toContain('已用')
  expect(alts[1]).toContain('滿')
  expect(alts[2]).toContain('開始 → 判斷')
  expect((await ui.find({ type: 'Markdown', text: /sequenceDiagram/ })) !== undefined).toBe(true)
  await ui.unmount()
})

test('the terminal and a plain reply are left to the engine', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>engine</Text>
  })

  const terminal = await $.ui.mount({ ...message(REPLY), surface: 'terminal' })
  expect((await terminal.find({ type: 'Text' }))?.text).toBe('engine')
  await terminal.unmount()

  const plain = await $.ui.mount({ ...message('只有文字，沒有特別的區塊。\n\n- 清單也照原樣'), surface: 'desktop' })
  expect((await plain.find({ type: 'Text' }))?.text).toBe('engine')
  await plain.unmount()
})

test('an unfinished fence while streaming is not drawn yet', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>engine</Text>
  })

  const ui = await $.ui.mount({ ...message('```mermaid\npie\n  "a" : 1'), surface: 'desktop' })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})

test('the buttons copy the alert text and hand the chart to the PNG helper', async ($, on) => {
  const copied: string[] = []
  const ran: string[][] = []
  on('ui.copy', (_, e) => {
    copied.push(e.text)

    return { value: { isCopied: true } }
  })
  on('process.run', (_, e) => {
    ran.push([...e.argv])

    return { value: { exitCode: 0, stdout: 'ok', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('session.info', () => ({ value: { platform: 'macos' } as never }))

  const ui = await $.ui.mount({ ...message('> [!NOTE]\n> 記得存檔\n\n```mermaid\npie\n  "a" : 1\n```'), surface: 'desktop' })

  await ui.press({ key: 'block-0-action-0' })
  expect(copied).toEqual(['記得存檔'])

  await ui.press({ key: 'block-1-action-1' })
  expect(ran[0]?.[0]).toBe('/usr/bin/osascript')
  await ui.unmount()
})

test('pressing a table cell copies its plain text', async ($, on) => {
  const copied: string[] = []
  on('ui.copy', (_, e) => {
    copied.push(e.text)

    return { value: { isCopied: true } }
  })
  on('ui.toast', () => ({ value: undefined }))

  const ui = await $.ui.mount({ ...message('| 項目 | 狀態 |\n|---|---|\n| **提示框** | `done` |\n| 流程圖 \\| A | 第二階段 |'), surface: 'desktop' })

  await ui.press({ key: 'block-0-cell-1-0-copy' })
  await ui.press({ key: 'block-0-cell-1-1-copy' })
  await ui.press({ key: 'block-0-cell-2-0-copy' })
  expect(copied).toEqual(['提示框', 'done', '流程圖 | A'])
  await ui.unmount()
})

test('a feature turned off is left to the app', { options: { tables: false } }, async $ => {
  const ui = await $.ui.mount({ ...message('| a | b |\n|---|---|\n| 1 | 2 |'), surface: 'desktop' })

  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
})

