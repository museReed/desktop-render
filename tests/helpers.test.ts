import { expect, test } from 'claude-code/testing'

import { svgSize } from '../hooks/clip'
import { describeFeatures, featuresOf, parseToggle } from '../hooks/features'
import { claudeDir, commandArgv, newestFirst, splitCommand } from '../hooks/hud'
import { columnWidths } from '../hooks/register'

test('a statusLine command splits into argv, quoted paths kept whole', () => {
  expect(splitCommand('"/Users/me/.local/bin/node" "/Users/me/.claude/plugins/claude-hud/statusline.mjs"')).toEqual([
    '/Users/me/.local/bin/node',
    '/Users/me/.claude/plugins/claude-hud/statusline.mjs',
  ])
  expect(splitCommand('"C:\\Program Files\\nodejs\\node.exe" C:\\hud\\index.js')).toEqual(['C:\\Program Files\\nodejs\\node.exe', 'C:\\hud\\index.js'])
})

test('a command with shell syntax goes through the platform shell', () => {
  expect(commandArgv('node a.js | head', 'macos')).toEqual(['/bin/sh', '-c', 'node a.js | head'])
  expect(commandArgv('node a.js | more', 'windows')).toEqual(['cmd.exe', '/d', '/s', '/c', 'node a.js | more'])
  expect(commandArgv('node a.js', 'windows')).toEqual(['node', 'a.js'])
})

test('the config folder comes from CLAUDE_CONFIG_DIR, else the home folder', () => {
  expect(claudeDir('macos', '', '/Users/me')).toBe('/Users/me/.claude')
  expect(claudeDir('macos', '/opt/claude', '/Users/me')).toBe('/opt/claude')
  expect(claudeDir('windows', '', 'C:\\Users\\me')).toBe('C:\\Users\\me\\.claude')
  expect(claudeDir('macos', '', '')).toBe('')
})

test('the newest claude-hud version comes first', () => {
  expect(newestFirst(['0.9.2', '0.15.3', '0.10.0'])).toEqual(['0.15.3', '0.10.0', '0.9.2'])
})

test('the PNG window takes the SVG natural size', () => {
  expect(svgSize('<svg viewBox="0 0 560 260" width="560" height="260.5"><g/></svg>')).toEqual({ width: 560, height: 261 })
})

test('/desktop-render arguments: on, off, status and mistakes', () => {
  expect(parseToggle('off tables')).toEqual({ key: 'tables', value: false })
  expect(parseToggle('on copybuttons')).toEqual({ key: 'copyButtons', value: true })
  expect(parseToggle('')).toBeNull()
  expect(parseToggle('status')).toBeNull()
  expect(parseToggle('off everything')).toBe('invalid')
  expect(describeFeatures(featuresOf({ tables: false }))).toContain('○ tables')
})

test('table columns get fixed widths in cells: CJK counts twice, 6 to 40 per column', () => {
  expect(columnWidths(['ab', '中文字'], [['x', '']])).toEqual([6, 8])
  expect(columnWidths(['long'], [['a'.repeat(100)]])).toEqual([40])
  expect(columnWidths(['`code`'], [['**bold text**']])).toEqual([11])
})
