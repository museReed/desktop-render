// mermaid 的 flowchart / graph 轉成 SVG。
//
// 支援：方向 LR、RL、TD、TB、BT；節點形狀 [ ]、( )、([ ])、[[ ]]、[( )]、(( ))、{ }、{{ }}、> ]、[/ /]；
// 箭頭 -->、---、-.->、-.-、==>、===、--o、--x、<-->；箭頭文字 -->|文字| 與 -- 文字 -->；
// 一行多個 A --> B --> C、A & B --> C、分號分隔。subgraph、style、classDef 等先忽略（照樣畫出裡面的節點）。
//
// 排版是簡化的分層法：依最長路徑分層，同層用重心法排順序，邊用直線或繞道的曲線。
// 只給自然大小，桌面 app 會把整張圖縮到可用寬度以內。

export type Flow = { svg: string; alt: string }

type Shape = 'rect' | 'round' | 'stadium' | 'subroutine' | 'cylinder' | 'circle' | 'diamond' | 'hexagon' | 'flag' | 'parallelogram'
type Node = { id: string; label: string; shape: Shape }
type Edge = { from: string; to: string; label: string; dashed: boolean; thick: boolean; head: 'arrow' | 'none' | 'circle' | 'cross'; both: boolean }

const SHAPES: { open: string; close: string; shape: Shape }[] = [
  { open: '([', close: '])', shape: 'stadium' },
  { open: '[[', close: ']]', shape: 'subroutine' },
  { open: '[(', close: ')]', shape: 'cylinder' },
  { open: '((', close: '))', shape: 'circle' },
  { open: '{{', close: '}}', shape: 'hexagon' },
  { open: '[/', close: '/]', shape: 'parallelogram' },
  { open: '[\\', close: '\\]', shape: 'parallelogram' },
  { open: '[', close: ']', shape: 'rect' },
  { open: '(', close: ')', shape: 'round' },
  { open: '{', close: '}', shape: 'diamond' },
  { open: '>', close: ']', shape: 'flag' },
]

const ID = /^\s*([\p{L}\p{N}_][\p{L}\p{N}_.-]*)/u
const LINK_LABEL_MIDDLE = /^\s*(--|==|-\.)\s*([^-=.|>][^|]*?)\s*(-{2,}>|={2,}>|\.-+>|-{2,}[ox]|-{3,}|={3,}|\.-+)/
const LINK = /^\s*(<?)(-{2,}>|={2,}>|-\.+->|-{2,}[ox]|-{3,}|={3,}|-\.+-)(?:\|([^|]*)\|)?/

function clean(label: string) {
  const trimmed = label.trim()
  const unquoted = /^".*"$/.test(trimmed) ? trimmed.slice(1, -1) : trimmed

  return unquoted.replace(/<br\s*\/?>/gi, '\n').replace(/&quot;/g, '"')
}

function linkOf(operator: string, arrowLeft: boolean, label: string): Omit<Edge, 'from' | 'to'> {
  return {
    label: clean(label),
    dashed: operator.includes('.'),
    thick: operator.includes('='),
    head: operator.endsWith('>') ? 'arrow' : operator.endsWith('o') ? 'circle' : operator.endsWith('x') ? 'cross' : 'none',
    both: arrowLeft,
  }
}

type Parsed = { direction: 'LR' | 'RL' | 'TB' | 'BT'; nodes: Map<string, Node>; edges: Edge[] }

export function parseFlow(source: string): Parsed | null {
  const lines = source
    .split('\n')
    .flatMap(line => line.split(';'))
    .map(line => line.replace(/%%.*$/, '').trim())
    .filter(line => line !== '')
  const head = /^(?:flowchart|graph)(?:\s+(LR|RL|TD|TB|BT))?\s*$/i.exec(lines[0] ?? '')

  if (head === null) {
    return null
  }

  const raw = (head[1] ?? 'TB').toUpperCase()
  const direction = raw === 'TD' ? 'TB' : (raw as Parsed['direction'])
  const nodes = new Map<string, Node>()
  const edges: Edge[] = []

  const readNode = (text: string): { id: string; rest: string } | null => {
    const match = ID.exec(text)

    if (match === null) {
      return null
    }

    const id = match[1] ?? ''
    let rest = text.slice(match[0].length)
    let label: string | null = null
    let shape: Shape = 'rect'

    for (const candidate of SHAPES) {
      if (rest.startsWith(candidate.open)) {
        const end = rest.indexOf(candidate.close, candidate.open.length)

        if (end !== -1) {
          label = rest.slice(candidate.open.length, end)
          shape = candidate.shape
          rest = rest.slice(end + candidate.close.length)
          break
        }
      }
    }

    const known = nodes.get(id)

    if (label !== null) {
      nodes.set(id, { id, label: clean(label), shape })
    } else if (known === undefined) {
      nodes.set(id, { id, label: id, shape: 'rect' })
    }

    return { id, rest }
  }

  const readGroup = (text: string): { ids: string[]; rest: string } | null => {
    const ids: string[] = []
    let rest = text

    for (;;) {
      const node = readNode(rest)

      if (node === null) {
        return ids.length === 0 ? null : { ids, rest }
      }

      ids.push(node.id)
      rest = node.rest
      const and = /^\s*&\s*/.exec(rest)

      if (and === null) {
        return { ids, rest }
      }

      rest = rest.slice(and[0].length)
    }
  }

  for (const line of lines.slice(1)) {
    if (/^(subgraph|end|style|classDef|class|click|linkStyle|direction)\b/.test(line)) {
      continue
    }

    let group = readGroup(line)

    if (group === null) {
      continue
    }

    let rest = group.rest

    for (;;) {
      let link: Omit<Edge, 'from' | 'to'> | null = null
      const middle = LINK_LABEL_MIDDLE.exec(rest)
      const plain = middle === null ? LINK.exec(rest) : null

      if (middle !== null) {
        link = linkOf(middle[3] ?? '-->', false, middle[2] ?? '')
        rest = rest.slice(middle[0].length)
      } else if (plain !== null) {
        link = linkOf(plain[2] ?? '-->', plain[1] === '<', plain[3] ?? '')
        rest = rest.slice(plain[0].length)
      }

      if (link === null) {
        break
      }

      const next = readGroup(rest)

      if (next === null) {
        break
      }

      for (const from of group.ids) {
        for (const to of next.ids) {
          edges.push({ from, to, ...link })
        }
      }

      group = next
      rest = next.rest
    }
  }

  return nodes.size === 0 ? null : { direction, nodes, edges }
}

// ---------- 版面 ----------

function units(text: string) {
  let count = 0

  for (const char of text) {
    count += (char.codePointAt(0) ?? 0) > 0x2e80 ? 2 : 1
  }

  return count
}

function escape(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const UNIT = 7.6
const LINE_H = 18
const NODE_FILL = '#2a2f3a'
const NODE_STROKE = '#6b8fd6'
const NODE_TEXT = '#e6e9ee'
const EDGE = '#8b919a'
const LABEL_FILL = '#1f232b'

type Box = { node: Node; lines: string[]; w: number; h: number; x: number; y: number; rank: number; order: number }

function sizeOf(node: Node): { lines: string[]; w: number; h: number } {
  const lines = node.label.split('\n')
  const textW = Math.max(...lines.map(line => units(line) * UNIT))
  const textH = lines.length * LINE_H
  let w = textW + 28
  let h = textH + 18

  if (node.shape === 'diamond') {
    w = textW * 1.5 + 30
    h = Math.max(textH * 1.6 + 24, 54)
  } else if (node.shape === 'circle') {
    w = Math.max(textW, textH) + 30
    h = w
  } else if (node.shape === 'hexagon' || node.shape === 'parallelogram' || node.shape === 'flag') {
    w = textW + 44
  }

  return { lines, w: Math.max(w, 44), h: Math.max(h, 36) }
}

export function flowchart(source: string): Flow | null {
  const parsed = parseFlow(source)

  if (parsed === null) {
    return null
  }

  const ids = [...parsed.nodes.keys()]
  const out = new Map<string, string[]>(ids.map(id => [id, []]))
  const into = new Map<string, string[]>(ids.map(id => [id, []]))

  // 找出造成循環的「回頭邊」，分層時先不算它們。
  const back = new Set<Edge>()
  const state = new Map<string, number>()
  const visit = (id: string) => {
    state.set(id, 1)

    for (const edge of parsed.edges.filter(item => item.from === id)) {
      const seen = state.get(edge.to) ?? 0

      if (seen === 1) {
        back.add(edge)
      } else if (seen === 0) {
        visit(edge.to)
      }
    }

    state.set(id, 2)
  }

  ids.forEach(id => {
    if ((state.get(id) ?? 0) === 0) {
      visit(id)
    }
  })

  for (const edge of parsed.edges) {
    if (!back.has(edge) && edge.from !== edge.to) {
      out.get(edge.from)?.push(edge.to)
      into.get(edge.to)?.push(edge.from)
    }
  }

  // 最長路徑分層。
  const rank = new Map<string, number>()
  const rankOf = (id: string, guard = 0): number => {
    const known = rank.get(id)

    if (known !== undefined) {
      return known
    }

    const parents = into.get(id) ?? []
    const value = parents.length === 0 || guard > ids.length ? 0 : Math.max(...parents.map(parent => rankOf(parent, guard + 1) + 1))
    rank.set(id, value)

    return value
  }

  ids.forEach(id => rankOf(id))

  const ranks: string[][] = []
  ids.forEach(id => {
    const at = rank.get(id) ?? 0
    ;(ranks[at] ??= []).push(id)
  })

  // 重心法排同層順序，上下來回幾次。
  const position = new Map<string, number>()
  const place = () => ranks.forEach(layer => layer.forEach((id, index) => position.set(id, index)))
  place()

  for (let sweep = 0; sweep < 4; sweep += 1) {
    const order = sweep % 2 === 0 ? ranks.slice(1) : ranks.slice(0, -1).reverse()

    for (const layer of order) {
      const center = (id: string) => {
        const neighbours = sweep % 2 === 0 ? into.get(id) ?? [] : out.get(id) ?? []
        const known = neighbours.map(item => position.get(item)).filter((value): value is number => value !== undefined)

        return known.length === 0 ? position.get(id) ?? 0 : known.reduce((sum, value) => sum + value, 0) / known.length
      }

      layer.sort((a, b) => center(a) - center(b))
      layer.forEach((id, index) => position.set(id, index))
    }
  }

  const boxes = new Map<string, Box>()
  ids.forEach(id => {
    const node = parsed.nodes.get(id)!
    boxes.set(id, { node, ...sizeOf(node), x: 0, y: 0, rank: rank.get(id) ?? 0, order: position.get(id) ?? 0 })
  })

  const horizontal = parsed.direction === 'LR' || parsed.direction === 'RL'
  const RANK_GAP = horizontal ? 70 : 56
  const NODE_GAP = horizontal ? 22 : 30
  const MARGIN = 16

  // 每層在「主軸」上的厚度，與每層在「側軸」上的總長度。
  const thickness = ranks.map(layer => Math.max(...layer.map(id => (horizontal ? boxes.get(id)!.w : boxes.get(id)!.h))))
  const spans = ranks.map(layer => layer.reduce((sum, id) => sum + (horizontal ? boxes.get(id)!.h : boxes.get(id)!.w), 0) + NODE_GAP * (layer.length - 1))
  const widest = Math.max(...spans)
  let main = MARGIN

  ranks.forEach((layer, index) => {
    let side = MARGIN + (widest - (spans[index] ?? 0)) / 2
    const depth = thickness[index] ?? 0

    for (const id of layer) {
      const box = boxes.get(id)!

      if (horizontal) {
        box.x = main + (depth - box.w) / 2
        box.y = side
        side += box.h + NODE_GAP
      } else {
        box.y = main + (depth - box.h) / 2
        box.x = side
        side += box.w + NODE_GAP
      }
    }

    main += depth + RANK_GAP
  })

  let width = horizontal ? main - RANK_GAP + MARGIN : widest + MARGIN * 2
  let height = horizontal ? widest + MARGIN * 2 : main - RANK_GAP + MARGIN

  // RL、BT：鏡射。
  if (parsed.direction === 'RL') {
    boxes.forEach(box => (box.x = width - box.x - box.w))
  } else if (parsed.direction === 'BT') {
    boxes.forEach(box => (box.y = height - box.y - box.h))
  }

  // 兩側各留一條「繞道」：回頭邊、會撞到節點的跨層邊都走這裡。
  const lanes = back.size
  const LANE = lanes === 0 ? 28 : 30 + lanes * 12

  boxes.forEach(box => {
    if (horizontal) {
      box.y += LANE
    } else {
      box.x += LANE
    }
  })

  if (horizontal) {
    height += LANE * 2
  } else {
    width += LANE * 2
  }

  // ---------- 畫 ----------

  const center = (box: Box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 })

  // 從中心往 (dx, dy) 方向，碰到節點外框的點（用外接矩形近似；菱形、圓形另算）。
  const boundary = (box: Box, dx: number, dy: number) => {
    const c = center(box)
    const hw = box.w / 2
    const hh = box.h / 2

    if (dx === 0 && dy === 0) {
      return c
    }

    let scale: number

    if (box.node.shape === 'diamond') {
      scale = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh)
    } else if (box.node.shape === 'circle') {
      scale = hw / Math.hypot(dx, dy)
    } else {
      scale = Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9))
    }

    return { x: c.x + dx * scale, y: c.y + dy * scale }
  }

  // 線段 p→q 有沒有穿過 box（box 外擴 4px）。
  const crosses = (p: { x: number; y: number }, q: { x: number; y: number }, box: Box) => {
    const x0 = box.x - 4
    const x1 = box.x + box.w + 4
    const y0 = box.y - 4
    const y1 = box.y + box.h + 4
    let t0 = 0
    let t1 = 1
    const dx = q.x - p.x
    const dy = q.y - p.y

    for (const [delta, start, low, high] of [
      [dx, p.x, x0, x1],
      [dy, p.y, y0, y1],
    ] as const) {
      if (Math.abs(delta) < 1e-9) {
        if (start < low || start > high) {
          return false
        }

        continue
      }

      let ta = (low - start) / delta
      let tb = (high - start) / delta

      if (ta > tb) {
        ;[ta, tb] = [tb, ta]
      }

      t0 = Math.max(t0, ta)
      t1 = Math.min(t1, tb)

      if (t0 > t1) {
        return false
      }
    }

    return true
  }

  let laneIndex = 0
  let edgesSvg = ''
  let labelsSvg = ''

  parsed.edges.forEach(edge => {
    const a = boxes.get(edge.from)
    const b = boxes.get(edge.to)

    if (a === undefined || b === undefined) {
      return
    }

    const stroke = `stroke="${EDGE}" stroke-width="${edge.thick ? 3 : 1.5}"${edge.dashed ? ' stroke-dasharray="5 4"' : ''} fill="none"`
    const end = edge.head === 'arrow' ? ' marker-end="url(#arrow)"' : edge.head === 'circle' ? ' marker-end="url(#dot)"' : edge.head === 'cross' ? ' marker-end="url(#cross)"' : ''
    const start = edge.both ? ' marker-start="url(#arrow)"' : ''
    let labelAt: { x: number; y: number }

    if (edge.from === edge.to) {
      // 自己連自己：在右上角畫一個小圈。
      const c = center(a)
      const x = a.x + a.w
      edgesSvg += `<path d="M${x - 6},${a.y} C${x + 30},${a.y - 30} ${x + 30},${c.y} ${x},${c.y}" ${stroke}${end}/>`
      labelAt = { x: x + 26, y: a.y - 8 }
    } else if (back.has(edge)) {
      // 回頭邊：走比較近的那一側外面的繞道，從節點朝外的那一邊進出，不穿過其他節點。
      const ca = center(a)
      const cb = center(b)
      const lane = laneIndex++
      const sideMid = horizontal ? height / 2 : width / 2
      const nearStart = ((horizontal ? ca.y + cb.y : ca.x + cb.x) / 2) < sideMid

      if (horizontal) {
        const y = nearStart ? LANE - 14 - lane * 12 : height - LANE + 14 + lane * 12
        const ya = nearStart ? a.y : a.y + a.h
        const yb = nearStart ? b.y : b.y + b.h
        edgesSvg += `<path d="M${ca.x},${ya} C${ca.x},${y} ${ca.x},${y} ${(ca.x + cb.x) / 2},${y} S${cb.x},${y} ${cb.x},${yb}" ${stroke}${end}${start}/>`
        labelAt = { x: (ca.x + cb.x) / 2, y }
      } else {
        const x = nearStart ? LANE - 14 - lane * 12 : width - LANE + 14 + lane * 12
        const xa = nearStart ? a.x : a.x + a.w
        const xb = nearStart ? b.x : b.x + b.w
        edgesSvg += `<path d="M${xa},${ca.y} C${x},${ca.y} ${x},${ca.y} ${x},${(ca.y + cb.y) / 2} S${x},${cb.y} ${xb},${cb.y}" ${stroke}${end}${start}/>`
        labelAt = { x, y: (ca.y + cb.y) / 2 }
      }
    } else {
      const ca = center(a)
      const cb = center(b)
      const blockers = [...boxes.values()].filter(box => box !== a && box !== b && crosses(ca, cb, box))

      if (blockers.length === 0) {
        const p = boundary(a, cb.x - ca.x, cb.y - ca.y)
        const q = boundary(b, ca.x - cb.x, ca.y - cb.y)
        edgesSvg += `<line x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${q.x.toFixed(1)}" y2="${q.y.toFixed(1)}" ${stroke}${end}${start}/>`
        labelAt = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
      } else {
        // 會撞到中間的節點：彎過去，從擋路節點比較近的那一側外面繞。
        const mid = { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 }
        let via: { x: number; y: number }

        if (horizontal) {
          const top = Math.min(...blockers.map(box => box.y)) - 16
          const bottom = Math.max(...blockers.map(box => box.y + box.h)) + 16
          via = { x: mid.x, y: Math.abs(top - mid.y) <= Math.abs(bottom - mid.y) ? top : bottom }
        } else {
          const left = Math.min(...blockers.map(box => box.x)) - 16
          const right = Math.max(...blockers.map(box => box.x + box.w)) + 16
          via = { x: Math.abs(left - mid.x) <= Math.abs(right - mid.x) ? left : right, y: mid.y }
        }

        const p = boundary(a, via.x - ca.x, via.y - ca.y)
        const q = boundary(b, via.x - cb.x, via.y - cb.y)
        // 二次曲線通過 via：控制點 = 2·via − (p+q)/2。
        const control = { x: 2 * via.x - (p.x + q.x) / 2, y: 2 * via.y - (p.y + q.y) / 2 }
        edgesSvg += `<path d="M${p.x.toFixed(1)},${p.y.toFixed(1)} Q${control.x.toFixed(1)},${control.y.toFixed(1)} ${q.x.toFixed(1)},${q.y.toFixed(1)}" ${stroke}${end}${start}/>`
        labelAt = via
      }
    }

    if (edge.label !== '') {
      const lines = edge.label.split('\n')
      const w = Math.max(...lines.map(line => units(line) * 6.8)) + 10
      const h = lines.length * 16 + 4
      labelsSvg += `<rect x="${(labelAt.x - w / 2).toFixed(1)}" y="${(labelAt.y - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h}" rx="4" fill="${LABEL_FILL}"/>`
      lines.forEach((line, index) => {
        labelsSvg += `<text x="${labelAt.x.toFixed(1)}" y="${(labelAt.y - h / 2 + 2 + 8 + index * 16).toFixed(1)}" font-size="12" fill="${EDGE}" text-anchor="middle" dominant-baseline="central">${escape(line)}</text>`
      })
    }
  })

  let nodesSvg = ''

  boxes.forEach(box => {
    const { x, y, w, h } = box
    const c = center(box)
    const paint = `fill="${NODE_FILL}" stroke="${NODE_STROKE}" stroke-width="1.5"`

    switch (box.node.shape) {
      case 'round':
        nodesSvg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" ${paint}/>`
        break
      case 'stadium':
        nodesSvg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" ${paint}/>`
        break
      case 'circle':
        nodesSvg += `<circle cx="${c.x}" cy="${c.y}" r="${w / 2}" ${paint}/>`
        break
      case 'diamond':
        nodesSvg += `<polygon points="${c.x},${y} ${x + w},${c.y} ${c.x},${y + h} ${x},${c.y}" ${paint}/>`
        break
      case 'hexagon':
        nodesSvg += `<polygon points="${x + 14},${y} ${x + w - 14},${y} ${x + w},${c.y} ${x + w - 14},${y + h} ${x + 14},${y + h} ${x},${c.y}" ${paint}/>`
        break
      case 'parallelogram':
        nodesSvg += `<polygon points="${x + 12},${y} ${x + w},${y} ${x + w - 12},${y + h} ${x},${y + h}" ${paint}/>`
        break
      case 'flag':
        nodesSvg += `<polygon points="${x},${y} ${x + w},${y} ${x + w},${y + h} ${x},${y + h} ${x + 14},${c.y}" ${paint}/>`
        break
      case 'subroutine':
        nodesSvg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${paint}/><line x1="${x + 7}" y1="${y}" x2="${x + 7}" y2="${y + h}" stroke="${NODE_STROKE}"/><line x1="${x + w - 7}" y1="${y}" x2="${x + w - 7}" y2="${y + h}" stroke="${NODE_STROKE}"/>`
        break
      case 'cylinder':
        nodesSvg += `<path d="M${x},${y + 6} A${w / 2},6 0 0 1 ${x + w},${y + 6} L${x + w},${y + h - 6} A${w / 2},6 0 0 1 ${x},${y + h - 6} Z" ${paint}/><path d="M${x},${y + 6} A${w / 2},6 0 0 0 ${x + w},${y + 6}" fill="none" stroke="${NODE_STROKE}" stroke-width="1.5"/>`
        break
      default:
        nodesSvg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" ${paint}/>`
    }

    const top = c.y - ((box.lines.length - 1) * LINE_H) / 2
    box.lines.forEach((line, index) => {
      nodesSvg += `<text x="${c.x}" y="${(top + index * LINE_H).toFixed(1)}" font-size="14" fill="${NODE_TEXT}" text-anchor="middle" dominant-baseline="central">${escape(line)}</text>`
    })
  })

  const defs = `<defs>
<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 Z" fill="${EDGE}"/></marker>
<marker id="dot" viewBox="0 0 10 10" refX="5" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9"><circle cx="5" cy="5" r="4" fill="${EDGE}"/></marker>
<marker id="cross" viewBox="0 0 10 10" refX="5" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10"><path d="M1,1 L9,9 M9,1 L1,9" stroke="${EDGE}" stroke-width="2"/></marker>
</defs>`
  const w = Math.ceil(width)
  const h = Math.ceil(height)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif">${defs}${edgesSvg}${nodesSvg}${labelsSvg}</svg>`
  const alt = `Flowchart: ${parsed.edges.map(edge => `${parsed.nodes.get(edge.from)?.label ?? edge.from} → ${parsed.nodes.get(edge.to)?.label ?? edge.to}${edge.label === '' ? '' : ` (${edge.label})`}`).join('; ') || [...parsed.nodes.values()].map(node => node.label).join(', ')}`

  return { svg, alt: alt.replace(/\n/g, ' ') }
}
