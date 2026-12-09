// mermaid 的 pie 與 xychart-beta 轉成 SVG。
// 不給 SVG 外部寬度以外的固定尺寸：width/height 只是「最大」的自然大小，桌面 app 會把圖
// 縮到可用寬度以內（viewBox 等比例縮放），所以視窗變窄時圖跟著縮，不會超出版面。
// flowchart／graph 交給 flowchart.ts。其他種類的 mermaid 回傳 null，交回一般 markdown 照原樣顯示。

import { flowchart } from './flowchart'

export type Chart = { svg: string; alt: string }

const PALETTE = ['#4e9af1', '#f5a524', '#2fbf71', '#e5484d', '#a46ef0', '#12b5c9', '#f76fa8', '#8d9a3a']
const TEXT = '#8b919a'
const GRID = '#8b919a55'
const FONT = 'font-family="-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"'

function escape(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function unquote(text: string) {
  const trimmed = text.trim()

  return /^".*"$/.test(trimmed) ? trimmed.slice(1, -1) : trimmed
}

function format(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(Math.abs(value) < 10 ? 2 : 1).replace(/\.?0+$/, '')
}

// 字串大約佔幾個「半形字」寬：CJK 算兩個。
function units(text: string) {
  let count = 0

  for (const char of text) {
    count += (char.codePointAt(0) ?? 0) > 0x2e80 ? 2 : 1
  }

  return count
}

function clip(text: string, maxUnits: number) {
  if (units(text) <= maxUnits) {
    return text
  }

  let out = ''

  for (const char of text) {
    if (units(out + char) > maxUnits - 1) {
      break
    }

    out += char
  }

  return `${out}…`
}

function svg(width: number, height: number, body: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" ${FONT}>${body}</svg>`
}

// ---------- pie ----------

export function pieChart(source: string): Chart | null {
  const lines = source.split('\n').map(line => line.trim()).filter(line => line !== '' && !line.startsWith('%%'))
  const head = lines[0] ?? ''

  if (!/^pie\b/.test(head)) {
    return null
  }

  let title = /\btitle\s+(.+)$/.exec(head)?.[1]?.trim() ?? ''
  const slices: { label: string; value: number }[] = []

  for (const line of lines.slice(1)) {
    const titled = /^title\s+(.+)$/.exec(line)

    if (titled !== null) {
      title = titled[1]?.trim() ?? ''
      continue
    }

    const slice = /^(".*?"|[^:]+)\s*:\s*(-?\d+(?:\.\d+)?)\s*$/.exec(line)

    if (slice !== null) {
      const value = Number(slice[2])

      if (value > 0) {
        slices.push({ label: unquote(slice[1] ?? ''), value })
      }
    }
  }

  const total = slices.reduce((sum, slice) => sum + slice.value, 0)

  if (slices.length === 0 || total <= 0) {
    return null
  }

  const top = title === '' ? 12 : 44
  const radius = 100
  const cx = 16 + radius
  const cy = top + radius
  const legendX = cx + radius + 32
  const rowHeight = 26
  const width = 560
  const height = Math.max(top + radius * 2 + 16, top + slices.length * rowHeight + 16)
  const maxLabel = Math.floor((width - legendX - 24) / 7.5)
  let parts = title === '' ? '' : `<text x="16" y="28" font-size="17" font-weight="600" fill="${TEXT}">${escape(clip(title, 64))}</text>`
  let angle = -Math.PI / 2

  slices.forEach((slice, index) => {
    const color = PALETTE[index % PALETTE.length]
    const sweep = (slice.value / total) * Math.PI * 2

    if (slices.length === 1) {
      parts += `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${color}"/>`
    } else {
      const x1 = cx + radius * Math.cos(angle)
      const y1 = cy + radius * Math.sin(angle)
      const x2 = cx + radius * Math.cos(angle + sweep)
      const y2 = cy + radius * Math.sin(angle + sweep)
      const large = sweep > Math.PI ? 1 : 0
      parts += `<path d="M${cx},${cy} L${x1.toFixed(2)},${y1.toFixed(2)} A${radius},${radius} 0 ${large} 1 ${x2.toFixed(2)},${y2.toFixed(2)} Z" fill="${color}" stroke="#00000022" stroke-width="1"/>`
    }

    angle += sweep

    const y = top + 8 + index * rowHeight
    const percent = ((slice.value / total) * 100).toFixed(1).replace(/\.0$/, '')
    parts += `<rect x="${legendX}" y="${y}" width="14" height="14" rx="3" fill="${color}"/>`
    parts += `<text x="${legendX + 22}" y="${y + 12}" font-size="14" fill="${TEXT}">${escape(clip(slice.label, maxLabel - 8))}  <tspan font-weight="600">${percent}%</tspan></text>`
  })

  const alt = `${title === '' ? 'Pie chart' : title}: ${slices.map(slice => `${slice.label} ${format(slice.value)}`).join(', ')}`

  return { svg: svg(width, height, parts), alt }
}

// ---------- xychart-beta ----------

type Series = { type: 'bar' | 'line'; name: string; values: number[] }

function list(text: string) {
  return text
    .split(',')
    .map(item => unquote(item))
    .filter(item => item !== '')
}

export function xyChart(source: string): Chart | null {
  const lines = source.split('\n').map(line => line.trim()).filter(line => line !== '' && !line.startsWith('%%'))

  if (!/^xychart-beta\b/.test(lines[0] ?? '')) {
    return null
  }

  let title = ''
  let categories: string[] = []
  let yLabel = ''
  let yMin: number | null = null
  let yMax: number | null = null
  const series: Series[] = []

  for (const line of lines.slice(1)) {
    let match: RegExpExecArray | null

    if ((match = /^title\s+(.+)$/.exec(line)) !== null) {
      title = unquote(match[1] ?? '')
    } else if ((match = /^x-axis\s*(".*?"|[^[\s]+)?\s*\[(.*)\]\s*$/.exec(line)) !== null) {
      categories = list(match[2] ?? '')
    } else if ((match = /^y-axis\s*(".*?"|[^\s\d-][^\s]*)?\s*(?:(-?\d+(?:\.\d+)?)\s*-->\s*(-?\d+(?:\.\d+)?))?\s*$/.exec(line)) !== null) {
      yLabel = match[1] === undefined ? '' : unquote(match[1])
      yMin = match[2] === undefined ? null : Number(match[2])
      yMax = match[3] === undefined ? null : Number(match[3])
    } else if ((match = /^(bar|line)\s*(".*?")?\s*\[(.*)\]\s*$/.exec(line)) !== null) {
      const values = list(match[3] ?? '').map(Number)

      if (values.every(value => Number.isFinite(value))) {
        series.push({ type: match[1] as 'bar' | 'line', name: match[2] === undefined ? '' : unquote(match[2]), values })
      }
    }
  }

  if (series.length === 0) {
    return null
  }

  const count = Math.max(categories.length, ...series.map(item => item.values.length))

  if (count === 0) {
    return null
  }

  while (categories.length < count) {
    categories.push(String(categories.length + 1))
  }

  const all = series.flatMap(item => item.values)
  const low = yMin ?? Math.min(0, ...all)
  const rawHigh = yMax ?? Math.max(...all)
  const high = rawHigh === low ? low + 1 : yMax ?? rawHigh + (rawHigh - low) * 0.08
  const hasLegend = series.some(item => item.name !== '')
  const width = 560
  const top = title === '' ? 16 : 48
  const left = 52
  const right = 16
  const bottom = 36 + (hasLegend ? 26 : 0)
  const plotHeight = 200
  const height = top + plotHeight + bottom
  const plotWidth = width - left - right
  const band = plotWidth / count
  const y = (value: number) => top + plotHeight - ((value - low) / (high - low)) * plotHeight
  let parts = title === '' ? '' : `<text x="16" y="28" font-size="17" font-weight="600" fill="${TEXT}">${escape(clip(title, 64))}</text>`

  if (yLabel !== '') {
    parts += `<text x="14" y="${top + plotHeight / 2}" font-size="12" fill="${TEXT}" transform="rotate(-90 14 ${top + plotHeight / 2})" text-anchor="middle">${escape(clip(yLabel, 30))}</text>`
  }

  for (let tick = 0; tick <= 4; tick += 1) {
    const value = low + ((high - low) * tick) / 4
    const at = y(value)
    parts += `<line x1="${left}" x2="${width - right}" y1="${at.toFixed(1)}" y2="${at.toFixed(1)}" stroke="${GRID}" stroke-width="1"/>`
    parts += `<text x="${left - 6}" y="${(at + 4).toFixed(1)}" font-size="11" fill="${TEXT}" text-anchor="end">${escape(format(Number(value.toPrecision(3))))}</text>`
  }

  const bars = series.filter(item => item.type === 'bar')
  const groupWidth = band * 0.72
  const barWidth = bars.length === 0 ? 0 : groupWidth / bars.length
  const labelUnits = Math.max(3, Math.floor(band / 6.5))

  categories.forEach((category, index) => {
    const cx = left + band * index + band / 2
    parts += `<text x="${cx.toFixed(1)}" y="${top + plotHeight + 18}" font-size="12" fill="${TEXT}" text-anchor="middle">${escape(clip(category, labelUnits))}</text>`
  })

  bars.forEach(item => {
    const color = PALETTE[series.indexOf(item) % PALETTE.length]
    const slot = bars.indexOf(item)

    item.values.forEach((value, index) => {
      const x = left + band * index + (band - groupWidth) / 2 + slot * barWidth
      const y0 = y(Math.max(low, Math.min(0, high)))
      const y1 = y(value)
      parts += `<rect x="${x.toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${Math.max(1, barWidth - 2).toFixed(1)}" height="${Math.abs(y0 - y1).toFixed(1)}" rx="2" fill="${color}"><title>${escape(`${categories[index] ?? ''}: ${format(value)}`)}</title></rect>`
    })
  })

  series
    .filter(item => item.type === 'line')
    .forEach(item => {
      const color = PALETTE[series.indexOf(item) % PALETTE.length]
      const points = item.values.map((value, index) => `${(left + band * index + band / 2).toFixed(1)},${y(value).toFixed(1)}`)
      parts += `<polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round"/>`
      points.forEach(point => {
        const [px, py] = point.split(',')
        parts += `<circle cx="${px}" cy="${py}" r="3.5" fill="${color}"/>`
      })
    })

  if (hasLegend) {
    let x = left
    const legendY = top + plotHeight + 42

    series.forEach((item, index) => {
      const name = item.name === '' ? `series ${index + 1}` : item.name
      const color = PALETTE[index % PALETTE.length]
      parts += `<rect x="${x}" y="${legendY - 10}" width="12" height="12" rx="2" fill="${color}"/>`
      parts += `<text x="${x + 18}" y="${legendY}" font-size="12" fill="${TEXT}">${escape(clip(name, 24))}</text>`
      x += 18 + units(clip(name, 24)) * 7 + 22
    })
  }

  const alt = `${title === '' ? 'Chart' : title}: ${series
    .map(item => `${item.name === '' ? item.type : item.name} ${item.values.map((value, index) => `${categories[index]} ${format(value)}`).join(', ')}`)
    .join('; ')}`

  return { svg: svg(width, height, parts), alt }
}

export function chartOf(source: string): Chart | null {
  return pieChart(source) ?? xyChart(source) ?? flowchart(source)
}
