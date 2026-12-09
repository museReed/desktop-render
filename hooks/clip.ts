// 複製按鈕要用的剪貼簿功能。
// 文字：$.ui.copy。PNG：macOS 的 osascript（JavaScript for Automation）用 AppKit 讀 SVG、
// 以 2 倍解析度畫在深色底上，再把 PNG 放進剪貼簿；做法參考 prismantis 的圖片複製。
// Windows：用內建的 Microsoft Edge 無頭模式把 SVG 截成 PNG，再用 PowerShell 放進剪貼簿。
import type { EngineInterface, RenderSurface } from 'claude-code'

export type Platform = 'macos' | 'windows' | 'wsl' | 'linux' | 'unknown'

export const canCopyPng = (platform: Platform) => platform === 'macos' || platform === 'windows'

const WIN_SVG_PNG = [
  'param([string]$Html, [string]$Png, [int]$Width, [int]$Height)',
  '$edge = @("${env:ProgramFiles(x86)}\\Microsoft\\Edge\\Application\\msedge.exe", "$env:ProgramFiles\\Microsoft\\Edge\\Application\\msedge.exe", "$env:LOCALAPPDATA\\Microsoft\\Edge\\Application\\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1',
  'if (-not $edge) { throw "Microsoft Edge not found" }',
  '$userData = Join-Path ([IO.Path]::GetTempPath()) "desktop-render-edge"',
  '$url = "file:///" + ($Html -replace "\\\\", "/")',
  '& $edge --headless=new --disable-gpu --hide-scrollbars --no-first-run --user-data-dir="$userData" --force-device-scale-factor=2 --window-size="$Width,$Height" --screenshot="$Png" $url 2>&1 | Out-Null',
  '$deadline = (Get-Date).AddSeconds(15)',
  'while (-not (Test-Path $Png) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 200 }',
  'if (-not (Test-Path $Png)) { throw "Edge did not write the PNG" }',
  'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
  '$image = [System.Drawing.Image]::FromFile($Png)',
  '[System.Windows.Forms.Clipboard]::SetImage($image)',
  '$image.Dispose()',
  '"ok"',
].join('\r\n')

// SVG 根元素上的自然大小；Edge 的視窗照這個大小開。
export function svgSize(svg: string) {
  const root = /<svg\b[^>]*>/.exec(svg)?.[0] ?? ''
  const width = Number.parseFloat(/\bwidth="([\d.]+)"/.exec(root)?.[1] ?? '560')
  const height = Number.parseFloat(/\bheight="([\d.]+)"/.exec(root)?.[1] ?? '400')

  return { width: Math.ceil(width), height: Math.ceil(height) }
}

const MAC_SVG_PNG = "ObjC.import('AppKit')\nvar svg = payload.svg, scale = 2\nvar data = $(svg).dataUsingEncoding($.NSUTF8StringEncoding)\nvar image = $.NSImage.alloc.initWithData(data)\nif (!image || image.isNil()) throw new Error('NSImage cannot read SVG')\nvar size = image.size\nvar w = Math.round(size.width * scale), h = Math.round(size.height * scale)\nvar rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, w, h, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0)\nrep.setSize(size)\n$.NSGraphicsContext.saveGraphicsState\n$.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep))\n$.NSColor.colorWithSRGBRedGreenBlueAlpha(0.11, 0.12, 0.14, 1).setFill\n$.NSRectFill($.NSMakeRect(0, 0, size.width, size.height))\nimage.drawInRect($.NSMakeRect(0, 0, size.width, size.height))\n$.NSGraphicsContext.restoreGraphicsState\nvar png = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $.NSDictionary.dictionary)\nvar pb = $.NSPasteboard.generalPasteboard\npb.clearContents\nif (!pb.setDataForType(png, $.NSPasteboardTypePNG)) throw new Error('Cannot write clipboard')\n'ok ' + w + 'x' + h\n"

export async function copyText($: EngineInterface, text: string, surface: RenderSurface, what: string) {
  const result = await $.ui.copy({ text, surface })
  $.ui.toast(result.isCopied ? `已複製${what}` : `無法複製${what}`)
}

export async function copyPng($: EngineInterface, svg: string, platform: Platform) {
  try {
    const result = platform === 'windows' ? await windowsPng($, svg) : await macPng($, svg)
    $.ui.toast(result.exitCode === 0 ? '已複製 PNG' : `無法複製 PNG：${result.stderr.trim().slice(0, 120)}`)
  } catch (error) {
    $.ui.toast(`無法複製 PNG：${error instanceof Error ? error.message : String(error)}`)
  }
}

async function macPng($: EngineInterface, svg: string) {
  return $.process.run(['/usr/bin/osascript', '-l', 'JavaScript', '-'], {
    stdin: `var payload = ${JSON.stringify({ svg })}\n${MAC_SVG_PNG}`,
    timeoutMs: 15000,
  })
}

async function windowsPng($: EngineInterface, svg: string) {
  const temp = (await $.env.get('TEMP')) ?? (await $.env.get('TMP')) ?? 'C:\\Windows\\Temp'
  const stamp = `${Date.now()}`
  const html = `${temp}\\desktop-render-${stamp}.html`
  const png = `${temp}\\desktop-render-${stamp}.png`
  const script = `${temp}\\desktop-render-png.ps1`
  const { width, height } = svgSize(svg)

  await $.fs.write(html, `<!DOCTYPE html><html><body style="margin:0;background:#1c1f24">${svg}</body></html>`)
  await $.fs.write(script, WIN_SVG_PNG)

  try {
    return await $.process.run(
      ['powershell.exe', '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script, '-Html', html, '-Png', png, '-Width', `${width}`, '-Height', `${height}`],
      { timeoutMs: 30000 },
    )
  } finally {
    await $.fs.remove(html).catch(() => undefined)
    await $.fs.remove(png).catch(() => undefined)
  }
}
