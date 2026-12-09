// 把 claude-hud 輸出裡的 ANSI SGR 顏色碼拆成「一段文字＋它的樣式」，讓橫帶用 Text 畫回顏色。
// 只認 claude-hud 會用到的那些：重設、粗體、dim、斜體、底線、16 色、256 色與 24-bit 前景色。

export type Segment = {
  text: string
  color?: string
  bold?: boolean
  dim?: boolean
  italic?: boolean
  underline?: boolean
}

type Style = Omit<Segment, 'text'>

// 16 色用接近一般終端機配色的 hex，在淺色與深色背景上都看得清楚。
const BASIC = ['#000000', '#cd3131', '#0dbc79', '#e5a50a', '#2472c8', '#bc3fbc', '#11a8cd', '#a0a0a0']
const BRIGHT = ['#666666', '#f14c4c', '#23d18b', '#f5c211', '#3b8eea', '#d670d6', '#29b8db', '#e5e5e5']

const SGR = /\u001b\[([0-9;]*)m/g
// 其他控制序列（游標移動、OSC 8 連結等）一律去掉。
const OTHER = /\u001b\[[0-9;?]*[A-Za-ln-z]|\u001b\]8;[^\u0007\u001b]*(?:\u0007|\u001b\\)/g

function hex(value: number) {
  return value.toString(16).padStart(2, '0')
}

function color256(index: number) {
  if (index < 8) {
    return BASIC[index]
  }

  if (index < 16) {
    return BRIGHT[index - 8]
  }

  if (index < 232) {
    const steps = [0, 95, 135, 175, 215, 255]
    const offset = index - 16
    const r = steps[Math.floor(offset / 36)] ?? 0
    const g = steps[Math.floor(offset / 6) % 6] ?? 0
    const b = steps[offset % 6] ?? 0

    return `#${hex(r)}${hex(g)}${hex(b)}`
  }

  const gray = 8 + (index - 232) * 10

  return `#${hex(gray)}${hex(gray)}${hex(gray)}`
}

function apply(style: Style, params: string): Style {
  const codes = params === '' ? [0] : params.split(';').map(Number)
  let next: Style = { ...style }

  for (let index = 0; index < codes.length; index += 1) {
    const code = codes[index] ?? 0

    if (code === 0) {
      next = {}
    } else if (code === 1) {
      next.bold = true
    } else if (code === 2) {
      next.dim = true
    } else if (code === 3) {
      next.italic = true
    } else if (code === 4) {
      next.underline = true
    } else if (code === 22) {
      delete next.bold
      delete next.dim
    } else if (code === 23) {
      delete next.italic
    } else if (code === 24) {
      delete next.underline
    } else if (code === 39) {
      delete next.color
    } else if (code >= 30 && code <= 37) {
      next.color = BASIC[code - 30]
    } else if (code >= 90 && code <= 97) {
      next.color = BRIGHT[code - 90]
    } else if (code === 38 && codes[index + 1] === 5) {
      next.color = color256(codes[index + 2] ?? 7)
      index += 2
    } else if (code === 38 && codes[index + 1] === 2) {
      const r = codes[index + 2] ?? 0
      const g = codes[index + 3] ?? 0
      const b = codes[index + 4] ?? 0
      next.color = `#${hex(r)}${hex(g)}${hex(b)}`
      index += 4
    } else if (code === 48 && (codes[index + 1] === 5 || codes[index + 1] === 2)) {
      // 背景色不畫，跳過它的參數。
      index += codes[index + 1] === 5 ? 2 : 4
    }
  }

  return next
}

export function parseLine(raw: string): Segment[] {
  const line = raw.replace(OTHER, '')
  const segments: Segment[] = []
  let style: Style = {}
  let last = 0

  for (const match of line.matchAll(SGR)) {
    const at = match.index ?? 0

    if (at > last) {
      segments.push({ ...style, text: line.slice(last, at) })
    }

    style = apply(style, match[1] ?? '')
    last = at + match[0].length
  }

  if (last < line.length) {
    segments.push({ ...style, text: line.slice(last) })
  }

  return segments
}
