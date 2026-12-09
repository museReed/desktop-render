// 把 claude-hud 的輸出重排成橫帶要的四行：
//   1. 專案位置 + model
//   2. context 用量
//   3. 5 小時用量
//   4. 一星期用量
// 工具、agent、todo 那幾行不顯示。只在這裡重排，不動 claude-hud 的設定，終端機版面不受影響。
import { parseLine } from './ansi'
import type { Segment } from './ansi'

type Group = Segment[]

function plain(group: Group) {
  return group.map(segment => segment.text).join('')
}

// 去掉一組片段頭尾的空白（空掉的片段整個拿掉）。
function trim(group: Group): Group {
  const out = group.map(segment => ({ ...segment }))

  while (out.length > 0 && (out[0]?.text.trimStart() ?? '') === '') {
    out.shift()
  }

  while (out.length > 0 && (out.at(-1)?.text.trimEnd() ?? '') === '') {
    out.pop()
  }

  const first = out[0]
  const last = out.at(-1)

  if (first !== undefined) {
    first.text = first.text.trimStart()
  }

  if (last !== undefined) {
    last.text = last.text.trimEnd()
  }

  return out
}

// 依 claude-hud 的「 | 」分隔符把一行拆成幾組，顏色跟著片段走。
function splitGroups(segments: Segment[]): Group[] {
  const groups: Group[] = [[]]

  for (const segment of segments) {
    const parts = segment.text.split(' | ')

    parts.forEach((part, index) => {
      if (index > 0) {
        groups.push([])
      }

      if (part !== '') {
        groups.at(-1)?.push({ ...segment, text: part })
      }
    })
  }

  return groups.map(trim).filter(group => group.length > 0)
}

// 「[model] █░░ 20%」拆成 model 與 context 兩段：在 ] 之後切開。
function splitModel(group: Group): [Group, Group] {
  const index = group.findIndex(segment => segment.text.includes(']'))

  if (index === -1) {
    return [group, []]
  }

  const segment = group[index]
  const cut = (segment?.text.indexOf(']') ?? 0) + 1
  const head = { ...segment, text: segment?.text.slice(0, cut) ?? '' }
  const tail = { ...segment, text: segment?.text.slice(cut) ?? '' }

  return [trim([...group.slice(0, index), head]), trim([tail, ...group.slice(index + 1)])]
}

function isActivity(text: string) {
  // 工具／agent／todo 那幾行以 ✓ ◐ ✗ ▸ 之類的狀態符號開頭。
  return /^[✓◐✗▸⚠●○]/.test(text.trim())
}

export function arrange(raw: readonly string[]): Segment[][] {
  let model: Group = []
  let context: Group = []
  let project: Group = []
  let fiveHour: Group = []
  let weekly: Group = []

  for (const line of raw) {
    const segments = parseLine(line)

    if (isActivity(plain(segments))) {
      continue
    }

    for (const group of splitGroups(segments)) {
      const text = plain(group)

      if (text.startsWith('[')) {
        ;[model, context] = splitModel(group)
      } else if (text.startsWith('Usage')) {
        fiveHour = group
      } else if (text.startsWith('Weekly')) {
        weekly = group
      } else if (project.length === 0 && !/^Context\b/.test(text)) {
        project = group
      } else if (/^Context\b/.test(text)) {
        context = group
      }
    }
  }

  if (context.length > 0 && !plain(context).startsWith('Context')) {
    context = [{ text: 'Context ', dim: true }, ...context]
  }

  const first: Group = project.length > 0 && model.length > 0 ? [...project, { text: '  ' }, ...model] : [...project, ...model]

  return [first, context, fiveHour, weekly].filter(row => row.length > 0)
}
