// 把一段回覆的 markdown 切成「一般 markdown」和這個 mod 要自己畫的區塊。
// 只認最外層（沒有縮排）的區塊；串流中還沒收尾的 fence 一律當一般 markdown，等它完整再畫。

export type AlertKind = 'note' | 'tip' | 'important' | 'warning' | 'caution'

export type Block =
  | { kind: 'md'; text: string }
  | { kind: 'alert'; alert: AlertKind; body: string; raw: string }
  | { kind: 'figure'; source: string; raw: string }
  | { kind: 'mermaid'; source: string; raw: string }
  | { kind: 'table'; header: string[]; rows: string[][]; raw: string }

const FENCE = /^(`{3,}|~{3,})\s*([^\s`]*)?.*$/
const ALERT = /^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i
const TABLE_ROW = /^\s*\|.*\|\s*$/
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

// 「| a | b |」拆成儲存格；\| 是儲存格裡的直線，不是分隔。
export function cellsOf(line: string): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  const cells: string[] = []
  let current = ''

  for (let index = 0; index < inner.length; index += 1) {
    const char = inner[index]

    if (char === '\\' && inner[index + 1] === '|') {
      current += '|'
      index += 1
    } else if (char === '|') {
      cells.push(current.trim())
      current = ''
    } else {
      current += char
    }
  }

  cells.push(current.trim())

  return cells
}

export function splitBlocks(text: string): Block[] {
  const lines = text.split('\n')
  const blocks: Block[] = []
  let md: string[] = []

  const flush = () => {
    const joined = md.join('\n')

    if (joined.trim() !== '') {
      blocks.push({ kind: 'md', text: joined })
    }

    md = []
  }

  let index = 0

  while (index < lines.length) {
    const line = lines[index] ?? ''
    const fence = FENCE.exec(line)

    if (fence !== null) {
      const marker = fence[1] ?? '```'
      const language = (fence[2] ?? '').toLowerCase()
      const close = lines.findIndex((other, at) => at > index && other.trim().startsWith(marker[0]!.repeat(marker.length)) && other.trim().replace(/[`~]/g, '') === '')

      if (close === -1) {
        // 沒收尾（還在串流）：剩下的全部當一般 markdown。
        md.push(...lines.slice(index))
        break
      }

      const body = lines.slice(index + 1, close).join('\n')
      const raw = lines.slice(index, close + 1).join('\n')

      if (language === 'figure') {
        flush()
        blocks.push({ kind: 'figure', source: body, raw })
      } else if (language === 'mermaid') {
        flush()
        blocks.push({ kind: 'mermaid', source: body, raw })
      } else {
        md.push(...lines.slice(index, close + 1))
      }

      index = close + 1
      continue
    }

    // 表格：表頭一行、分隔線一行，接著每一行都以 | 開頭結尾。
    if (TABLE_ROW.test(line) && TABLE_RULE.test(lines[index + 1] ?? '')) {
      const header = cellsOf(line)
      let at = index + 2
      const rows: string[][] = []

      while (at < lines.length && TABLE_ROW.test(lines[at] ?? '')) {
        const cells = cellsOf(lines[at] ?? '')
        rows.push(header.map((_, column) => cells[column] ?? ''))
        at += 1
      }

      // 串流中還沒寫完的那一行結尾沒有 |，不符合 TABLE_ROW，等它寫完才會出現在表格裡。
      flush()
      blocks.push({ kind: 'table', header, rows, raw: lines.slice(index, at).join('\n') })
      index = at
      continue
    }

    const alert = ALERT.exec(line)

    if (alert !== null) {
      const body: string[] = []
      let at = index + 1

      while (at < lines.length && /^>/.test(lines[at] ?? '')) {
        body.push((lines[at] ?? '').replace(/^>\s?/, ''))
        at += 1
      }

      flush()
      blocks.push({ kind: 'alert', alert: (alert[1] ?? 'note').toLowerCase() as AlertKind, body: body.join('\n'), raw: lines.slice(index, at).join('\n') })
      index = at
      continue
    }

    md.push(line)
    index += 1
  }

  flush()

  return blocks
}
