// ```figure 文字圖畫成 SVG。
//
// 用文字直接畫會歪：桌面 app 的行距讓上下兩行的 │ 接不起來，中文字寬也不一定剛好兩個英文字寬。
// 這裡改成「格子」：每個字元照它的欄位擺到固定的 x、y（中文佔兩格、在兩格中間置中），
// 框線字元（─│┌┐ 等）不用字型，而是畫成從格子中心延伸到邊的線段，所以一定接得上。
//
// 顏色標記：{warn:磁碟滿了}、{ok:...}、{note:...}、{dim:...}、{strong:...}、{accent:...}。

export type FigureStyle = 'plain' | 'accent' | 'warn' | 'ok' | 'note' | 'dim' | 'strong'
export type FigurePart = { text: string; style: FigureStyle }

const MARK = /\{(accent|warn|ok|note|dim|strong):([^{}]*)\}/g

const CELL_W = 9
const CELL_H = 20
const PAD = 8
const FONT_SIZE = 14

const COLORS: Record<FigureStyle, string> = {
  plain: '#aab1bc',
  accent: '#d97757',
  warn: '#f5a524',
  ok: '#2fbf71',
  note: '#4e9af1',
  dim: '#6f7682',
  strong: '#e6e9ee',
}

export function parseFigure(source: string): FigurePart[][] {
  return source.split('\n').map(line => {
    const parts: FigurePart[] = []
    let last = 0

    for (const match of line.matchAll(MARK)) {
      const at = match.index ?? 0

      if (at > last) {
        parts.push({ text: line.slice(last, at), style: 'plain' })
      }

      parts.push({ text: match[2] ?? '', style: (match[1] ?? 'plain') as FigureStyle })
      last = at + match[0].length
    }

    if (last < line.length) {
      parts.push({ text: line.slice(last), style: 'plain' })
    }

    return parts
  })
}

export function charWidth(char: string): number {
  const code = char.codePointAt(0) ?? 0

  return (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1faff)
    ? 2
    : 1
}

// 框線字元：往上、右、下、左各延伸什麼線（0 沒有、1 細、2 雙線、3 粗）。
type Arms = [number, number, number, number]

const BOX: Record<string, Arms> = {
  '─': [0, 1, 0, 1], '│': [1, 0, 1, 0], '┌': [0, 1, 1, 0], '┐': [0, 0, 1, 1], '└': [1, 1, 0, 0], '┘': [1, 0, 0, 1],
  '├': [1, 1, 1, 0], '┤': [1, 0, 1, 1], '┬': [0, 1, 1, 1], '┴': [1, 1, 0, 1], '┼': [1, 1, 1, 1],
  '╭': [0, 1, 1, 0], '╮': [0, 0, 1, 1], '╰': [1, 1, 0, 0], '╯': [1, 0, 0, 1], '╴': [0, 0, 0, 1], '╶': [0, 1, 0, 0], '╵': [1, 0, 0, 0], '╷': [0, 0, 1, 0],
  '═': [0, 2, 0, 2], '║': [2, 0, 2, 0], '╔': [0, 2, 2, 0], '╗': [0, 0, 2, 2], '╚': [2, 2, 0, 0], '╝': [2, 0, 0, 2],
  '╠': [2, 2, 2, 0], '╣': [2, 0, 2, 2], '╦': [0, 2, 2, 2], '╩': [2, 2, 0, 2], '╬': [2, 2, 2, 2],
  '━': [0, 3, 0, 3], '┃': [3, 0, 3, 0], '┏': [0, 3, 3, 0], '┓': [0, 0, 3, 3], '┗': [3, 3, 0, 0], '┛': [3, 0, 0, 3],
  '┣': [3, 3, 3, 0], '┫': [3, 0, 3, 3], '┳': [0, 3, 3, 3], '┻': [3, 3, 0, 3], '╋': [3, 3, 3, 3],
}

// 箭頭：朝哪個方向（上右下左），三角形或線加箭頭。
const ARROWS: Record<string, { dir: number; line: boolean }> = {
  '►': { dir: 1, line: false }, '▶': { dir: 1, line: false }, '◄': { dir: 3, line: false }, '◀': { dir: 3, line: false },
  '▲': { dir: 0, line: false }, '▼': { dir: 2, line: false },
  '→': { dir: 1, line: true }, '←': { dir: 3, line: true }, '↑': { dir: 0, line: true }, '↓': { dir: 2, line: true },
}

function escape(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function boxPath(x: number, y: number, arms: Arms, color: string) {
  const cx = x + CELL_W / 2
  const cy = y + CELL_H / 2
  const ends = [
    [cx, y],
    [x + CELL_W, cy],
    [cx, y + CELL_H],
    [x, cy],
  ] as const
  let out = ''

  arms.forEach((kind, side) => {
    if (kind === 0) {
      return
    }

    const [ex, ey] = ends[side] ?? [cx, cy]

    if (kind === 2) {
      // 雙線：中心線兩側各偏 1.5px。
      const vertical = side === 0 || side === 2
      for (const offset of [-1.5, 1.5]) {
        const dx = vertical ? offset : 0
        const dy = vertical ? 0 : offset
        out += `<line x1="${cx + dx}" y1="${cy + dy}" x2="${ex + dx}" y2="${ey + dy}" stroke="${color}" stroke-width="1"/>`
      }
    } else {
      out += `<line x1="${cx}" y1="${cy}" x2="${ex}" y2="${ey}" stroke="${color}" stroke-width="${kind === 3 ? 2.6 : 1.3}" stroke-linecap="square"/>`
    }
  })

  return out
}

function arrowPath(x: number, y: number, dir: number, line: boolean, color: string) {
  const cx = x + CELL_W / 2
  const cy = y + CELL_H / 2
  const size = 4.5
  // 以「朝右」畫，再旋轉。
  const head = `<path d="M${cx + size},${cy} L${cx - size},${cy - size} L${cx - size},${cy + size} Z" fill="${color}" transform="rotate(${dir * 90 - 90} ${cx} ${cy})"/>`
  const shaft = line ? `<line x1="${cx - CELL_W / 2}" y1="${cy}" x2="${cx}" y2="${cy}" stroke="${color}" stroke-width="1.3" transform="rotate(${dir * 90 - 90} ${cx} ${cy})"/>` : ''

  return shaft + head
}

export type FigureChart = { svg: string; alt: string }

export function figureSvg(source: string): FigureChart {
  // 頭尾的空行拿掉。
  const rows = parseFigure(source.replace(/^\n+|\n+$/g, ''))
  let columns = 0
  let body = ''

  rows.forEach((parts, row) => {
    let column = 0
    const y = PAD + row * CELL_H

    for (const part of parts) {
      const color = COLORS[part.style]

      for (const char of part.text) {
        const width = charWidth(char)
        const x = PAD + column * CELL_W
        const box = BOX[char]
        const arrow = ARROWS[char]

        if (box !== undefined) {
          body += boxPath(x, y, box, color)
        } else if (arrow !== undefined) {
          body += arrowPath(x, y, arrow.dir, arrow.line, color)
        } else if (char === '█') {
          body += `<rect x="${x}" y="${y + 2}" width="${CELL_W}" height="${CELL_H - 4}" fill="${color}"/>`
        } else if (char === '▏') {
          body += `<rect x="${x + CELL_W / 2 - 0.75}" y="${y + 2}" width="1.5" height="${CELL_H - 4}" fill="${color}"/>`
        } else if (char !== ' ') {
          const weight = part.style === 'strong' ? ' font-weight="700"' : ''
          // 全形字佔兩格（18px），用大一點的字級把兩格填滿，字距才不會鬆。
          const size = width === 2 ? ' font-size="16.5"' : ''
          body += `<text x="${x + (width * CELL_W) / 2}" y="${y + CELL_H / 2}" fill="${color}"${weight}${size} text-anchor="middle" dominant-baseline="central">${escape(char)}</text>`
        }

        column += width
      }
    }

    columns = Math.max(columns, column)
  })

  const width = PAD * 2 + columns * CELL_W
  const height = PAD * 2 + rows.length * CELL_H
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="SF Mono, Menlo, Consolas, monospace" font-size="${FONT_SIZE}">${body}</svg>`
  const alt = rows
    .map(parts => parts.map(part => part.text).join('').trimEnd())
    .join('\n')
    .trim()

  return { svg, alt: alt === '' ? 'Figure' : alt }
}
