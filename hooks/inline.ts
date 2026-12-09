// 儲存格裡的行內 markdown 轉成「一段文字＋樣式」：**粗體**、*斜體*、`code`、~~刪除線~~、[連結](網址)。
// 儲存格要放進 Button 才能點，而 Button 只能放文字，所以不能直接用 Markdown 元件。

export type InlinePart = { text: string; bold?: boolean; italic?: boolean; code?: boolean; strike?: boolean; link?: boolean }

const TOKEN = /(\*\*|__)(.+?)\1|(\*|_)(?=\S)(.+?)(?<=\S)\3|`([^`]+)`|~~(.+?)~~|\[([^\]]+)\]\(([^)\s]+)\)/g

export function parseInline(text: string): InlinePart[] {
  const parts: InlinePart[] = []
  let last = 0

  for (const match of text.matchAll(TOKEN)) {
    const at = match.index ?? 0

    if (at > last) {
      parts.push({ text: text.slice(last, at) })
    }

    if (match[2] !== undefined) {
      parts.push(...parseInline(match[2]).map(part => ({ ...part, bold: true })))
    } else if (match[4] !== undefined) {
      parts.push(...parseInline(match[4]).map(part => ({ ...part, italic: true })))
    } else if (match[5] !== undefined) {
      parts.push({ text: match[5], code: true })
    } else if (match[6] !== undefined) {
      parts.push(...parseInline(match[6]).map(part => ({ ...part, strike: true })))
    } else if (match[7] !== undefined) {
      parts.push({ text: match[7], link: true })
    }

    last = at + match[0].length
  }

  if (last < text.length) {
    parts.push({ text: text.slice(last) })
  }

  return parts.map(part => ({ ...part, text: part.text.replace(/<br\s*\/?>/gi, '\n') }))
}

// 複製用的純文字：去掉 markdown 符號。
export function plainText(text: string) {
  return parseInline(text)
    .map(part => part.text)
    .join('')
}
