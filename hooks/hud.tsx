import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionRateLimit } from 'claude-code'
import type { HudLines } from '../types'

import { arrange } from './layout'

// claude-hud 平常是終端機的 statusLine：Claude Code 把一段 JSON 從 stdin 餵給它，再把
// stdout 畫在輸入框下面。桌面 app 不畫 statusLine，所以這裡自己拼出同樣的 JSON、
// 跑同一個 claude-hud，把輸出放進輸入框上方的橫帶。
//
// 找 claude-hud 的順序：
// 1. 設定裡的 hudCommand。
// 2. settings.json 的 statusLine.command（裡面有 claude-hud 才用）。
// 3. 自己找 node，再到 plugins/cache/claude-hud 找最新版的 dist/index.js。
// settings.json 和 plugins 都在 claudeDir() 找到的設定資料夾裡。
// macOS、Linux、Windows 都適用；找不到就不畫橫帶。

const REFRESH_MS = 5000

const lines = atom({ plugin: 'desktop-render', key: 'hudLines' } as const, [] as HudLines)

let isRunning = false
let stopTimer: (() => void) | null = null
// undefined：還沒找過；null：找過但找不到。
let command: readonly string[] | null | undefined

type Platform = 'macos' | 'windows' | 'wsl' | 'linux' | 'unknown'

// 把一行指令拆成 argv，認得雙引號和單引號。
export function splitCommand(line: string): string[] {
  const argv: string[] = []
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g

  for (const match of line.matchAll(pattern)) {
    argv.push(match[1] ?? match[2] ?? match[3] ?? '')
  }

  return argv
}

// 有管線、變數之類的 shell 語法時，交給 shell 執行。
export function commandArgv(line: string, platform: Platform): string[] {
  if (!/[|&;<>$`()]/.test(line)) {
    return splitCommand(line)
  }

  return platform === 'windows' ? ['cmd.exe', '/d', '/s', '/c', line] : ['/bin/sh', '-c', line]
}

function join(platform: Platform, ...parts: string[]) {
  const separator = platform === 'windows' ? '\\' : '/'

  return parts.filter(part => part !== '').join(separator)
}

// 版本號由大到小排，例如 0.10.0 排在 0.9.2 前面。
export function newestFirst(names: readonly string[]) {
  const key = (name: string) => name.split(/[.-]/).map(part => Number.parseInt(part, 10) || 0)

  return [...names].sort((a, b) => {
    const left = key(a)
    const right = key(b)

    for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
      const diff = (right[index] ?? 0) - (left[index] ?? 0)

      if (diff !== 0) {
        return diff
      }
    }

    return 0
  })
}

async function works($: EngineInterface, argv: readonly string[]) {
  try {
    const result = await $.process.run(argv, { timeoutMs: 5000 })

    return result.exitCode === 0
  } catch {
    return false
  }
}

async function findNode($: EngineInterface, platform: Platform, home: string) {
  const candidates: string[] = []

  if (platform === 'windows') {
    const appData = (await $.env.get('APPDATA')) ?? join(platform, home, 'AppData', 'Roaming')
    const localAppData = (await $.env.get('LOCALAPPDATA')) ?? join(platform, home, 'AppData', 'Local')
    const programFiles = (await $.env.get('ProgramFiles')) ?? 'C:\\Program Files'

    candidates.push(
      'node.exe',
      join(platform, programFiles, 'nodejs', 'node.exe'),
      join(platform, appData, 'fnm', 'aliases', 'default', 'node.exe'),
      join(platform, localAppData, 'fnm', 'aliases', 'default', 'node.exe'),
      join(platform, localAppData, 'Volta', 'bin', 'node.exe'),
      join(platform, appData, 'nvm', 'current', 'node.exe'),
    )
  } else {
    candidates.push(
      'node',
      join(platform, home, '.local', 'share', 'fnm', 'aliases', 'default', 'bin', 'node'),
      join(platform, home, 'Library', 'Application Support', 'fnm', 'aliases', 'default', 'bin', 'node'),
      join(platform, home, '.volta', 'bin', 'node'),
      '/opt/homebrew/bin/node',
      '/usr/local/bin/node',
      '/usr/bin/node',
    )
  }

  for (const candidate of candidates) {
    if (await works($, [candidate, '--version'])) {
      return candidate
    }
  }

  return null
}

// Claude Code 的設定資料夾：CLAUDE_CONFIG_DIR，否則是家目錄底下的 .claude。
// session.info 的 configRoot 是專案設定的資料夾，大多數 session 沒有值，不能拿來找 ~/.claude。
export function claudeDir(platform: Platform, configDir: string, home: string) {
  if (configDir !== '') {
    return configDir
  }

  return home === '' ? '' : join(platform, home, '.claude')
}

async function findCommand($: EngineInterface, override: string): Promise<readonly string[] | null> {
  const info = await $.session.info()
  const platform: Platform = info.platform ?? 'unknown'

  if (override.trim() !== '') {
    return commandArgv(override.trim(), platform)
  }

  const home = (platform === 'windows' ? await $.env.get('USERPROFILE') : await $.env.get('HOME')) ?? ''
  const configRoot = claudeDir(platform, (await $.env.get('CLAUDE_CONFIG_DIR')) ?? '', home)

  if (configRoot === '') {
    return null
  }

  // settings.json 的 statusLine 已經寫好 node 和 claude-hud 的路徑時，直接用它。
  try {
    const settings = JSON.parse(await $.fs.read(join(platform, configRoot, 'settings.json'))) as {
      statusLine?: { command?: unknown }
    }
    const line = settings.statusLine?.command

    if (typeof line === 'string' && /claude-hud/i.test(line)) {
      return commandArgv(line, platform)
    }
  } catch {
    // 沒有 settings.json 或讀不懂：往下自己找。
  }

  const cache = join(platform, configRoot, 'plugins', 'cache', 'claude-hud', 'claude-hud')

  try {
    const versions = newestFirst((await $.fs.list(cache)).map(entry => entry.name))

    for (const version of versions) {
      const script = join(platform, cache, version, 'dist', 'index.js')

      if (await $.fs.exists(script)) {
        const node = await findNode($, platform, home)

        return node === null ? null : [node, script]
      }
    }
  } catch {
    // 沒裝 claude-hud。
  }

  return null
}

function limitWindow(rateLimits: readonly SessionRateLimit[], kind: string) {
  const found = rateLimits.find(item => item.kind === kind)

  if (found === undefined) {
    return null
  }

  const resetsAt = found.resetsAt === undefined ? Number.NaN : Date.parse(found.resetsAt)

  return {
    used_percentage: found.percentUsed,
    resets_at: Number.isNaN(resetsAt) ? null : Math.floor(resetsAt / 1000),
  }
}

async function refresh($: EngineInterface, override: string) {
  if (isRunning) {
    return
  }

  isRunning = true

  try {
    if (command === undefined) {
      command = await findCommand($, override)
    }

    if (command === null) {
      return
    }

    const [usage, info, model, cwd, root, version] = await Promise.all([
      $.session.usage(),
      $.session.info(),
      $.session.model(),
      $.session.cwd(),
      $.session.root(),
      $.session.version(),
    ])

    const payload = {
      transcript_path: info.transcriptPath,
      cwd,
      version: version.version,
      workspace: { current_dir: cwd, project_dir: root },
      model: { id: model, display_name: model },
      context_window: {
        context_window_size: usage.context.window,
        total_input_tokens: usage.context.tokens ?? null,
        used_percentage: usage.context.percent ?? null,
        remaining_percentage: usage.context.percent === undefined ? null : 100 - usage.context.percent,
      },
      cost: usage.cost === undefined ? null : { total_cost_usd: usage.cost.usd },
      rate_limits: {
        five_hour: limitWindow(usage.rateLimits, 'five_hour'),
        seven_day: limitWindow(usage.rateLimits, 'seven_day'),
      },
    }

    const result = await $.process.run(command, {
      stdin: JSON.stringify(payload),
      // 給很寬的欄數，讓 claude-hud 不要自己換行；換行由 arrange 決定。
      env: { COLUMNS: '404' },
      timeoutMs: 10000,
    })

    // 保留 SGR 顏色碼，畫的時候再由 arrange 重排、拆成帶顏色的片段。
    const next = result.stdout
      .split(/\r?\n/)
      .map(line => line.trimEnd())
      .filter(line => line.replace(/\u001b\[[0-9;]*m/g, '').trim() !== '')

    await update($, lines, () => next)
  } catch {
    // 跑不起來就保留上一次的內容；橫帶不該噴錯。
  } finally {
    isRunning = false
  }
}

export function hudSettings(options: Readonly<Record<string, unknown>>) {
  return {
    where: typeof options.hud === 'string' ? options.hud : 'desktop',
    override: typeof options.hudCommand === 'string' ? options.hudCommand : '',
  }
}

// register.tsx 的 session.start 呼叫這個函式，開始定時更新。
export function startHud($: EngineInterface, options: Readonly<Record<string, unknown>>) {
  const { where, override } = hudSettings(options)

  if (where === 'off') {
    return
  }

  stopTimer?.()
  const timer = $.clock.every(REFRESH_MS, () => {
    void refresh($, override)
  })
  stopTimer = () => timer.cancel()
  void refresh($, override)
}

// register.tsx 會呼叫這個函式（一個 plugin 只能有一個 hooks module）。
export const registerHud: Register = (on, options) => {
  const { where, override } = hudSettings(options)

  if (where === 'off') {
    return
  }

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    void refresh($, override)

    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (where === 'desktop' && e.surface !== 'desktop') {
      return next(e)
    }

    const rows = arrange(await read($, lines))

    if (e.props.hasSurvey || rows.length === 0) {
      return next(e)
    }

    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        {rows.map((segments, row) => (
          <Box key={`row-${row}`} flexDirection="row">
            {segments.map((segment, index) => (
              <Text
                key={`seg-${row}-${index}`}
                color={segment.color}
                dimColor={segment.dim}
                bold={segment.bold}
                italic={segment.italic}
                underline={segment.underline}
                mono
              >
                {segment.text}
              </Text>
            ))}
          </Box>
        ))}
      </Box>
    )
  })
}
