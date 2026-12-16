# desktop-render

A Claude Code mod that draws richer replies in the **Claude Code desktop app** (macOS and Windows), always sized to fit the window:

| Block | How you write it | What you get |
|---|---|---|
| Alerts | `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]` | A colored box with an icon and a copy button |
| Tables | Markdown tables | Fixed-width columns that wrap their text; a table wider than the window scrolls sideways. Click any cell to copy its plain text; **Copy table** copies the markdown |
| Figures | A ```` ```figure ```` code block of box-drawing text | Drawn as SVG so box lines always join; copy as text or PNG |
| Charts | ```` ```mermaid ```` `pie`, `xychart-beta` and `flowchart` / `graph` | Drawn as SVG; copy the mermaid source or a PNG |
| claude-hud band | Nothing: needs [claude-hud](https://github.com/jarrodwatts/claude-hud) installed | claude-hud's status line above the prompt in the desktop app, which has no status line of its own |

Replies without any of these blocks are left to the app's own renderer, and the terminal is never touched (except the claude-hud band when `hud` is set to `all`).

## Install

At the prompt of a terminal session:

```
/plugin install desktop-render --marketplace museReed/desktop-render
```

Answer `y` to add the marketplace, then pick a scope (user scope loads it in every session, the desktop app's included).

From a shell:

```bash
claude plugin install desktop-render --marketplace museReed/desktop-render
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `museReed/desktop-render`, then **Add plugin**.

## The `/desktop-render` command

| Command | What it does |
|---|---|
| `/desktop-render` | Shows every block as an example, with buttons that turn each feature on or off |
| `/desktop-render status` | Lists which features are on |
| `/desktop-render off tables` | Turns a feature off (`on` turns it back on) |

Features: `enabled`, `tables`, `alerts`, `figures`, `charts`, `copyButtons`. The same switches are in the plugin's settings, with two more:

- `hud`: `desktop` (default), `all` or `off`: where the claude-hud band shows.
- `hudCommand`: the command that runs claude-hud. Leave it empty to use the `statusLine` command in `settings.json`, or else to find `node` and the installed claude-hud plugin automatically.

## Copy PNG

- **macOS**: renders the SVG with the system's AppKit through `osascript`, at 2× on a dark background.
- **Windows**: renders the SVG with Microsoft Edge in headless mode, then puts the PNG on the clipboard with PowerShell. Needs Edge, which Windows 10 and 11 include.
- Linux: the PNG button is hidden; the other copy buttons work.

## Limits

- Flowcharts use a simple layered layout; `subgraph`, `style` and `classDef` are ignored (their nodes are still drawn). Other mermaid diagrams (sequence, gantt, mindmap…) stay as code.
- Colors are tuned for the dark theme.
- A figure is drawn cell by cell from its text, so a figure whose lines are miscounted is drawn crooked too.

---

## 中文說明

讓 **Claude Code 桌面 app** 的回覆更好讀的 mod，所有內容都會縮到視窗寬度以內，不會超出版面：

- **提示框**：`> [!NOTE]` 等五種，畫成有顏色的框。
- **表格**：每欄固定寬度、文字在欄內換行，比視窗寬的表格可以左右捲動；點任一儲存格就複製那一格的純文字；「複製表格」複製整張 markdown。
- **figure 文字圖**：用 SVG 逐格畫，框線一定接得上；可以複製文字或 PNG。
- **mermaid 圖**：圓餅圖、長條圖、流程圖畫成 SVG；可以複製原始碼或 PNG。
- **claude-hud 橫帶**：桌面 app 沒有狀態列，這個 mod 把 claude-hud 的內容畫在輸入框上方（要先安裝 claude-hud）。會自動找 node 和 claude-hud，macOS 和 Windows 都適用。

輸入 `/desktop-render` 會顯示範例和功能開關；`/desktop-render off tables` 可以關掉表格接手。

## License

MIT
