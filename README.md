<img src="icons/icon-192.png" width="96" alt="glance icon: a small face peeking in from the corner">

# glance

I work with a lot of `.md` files, and opening them was always a bit annoying. An editor felt like too much just to read something, and a browser shows you raw text.

The one viewer I actually liked was the markdown preview in PowerToys Peek. Select a file, press a shortcut, and it's there, rendered properly. But it only works from File Explorer, and it closes the moment you click away.

So I pulled that previewer out into its own app, then kept going.

**Double-click a `.md` file and it opens rendered, in a window that stays.** Tabs, an outline, live reload, and a quick editor for when you need to change a line.

> Early days: I use it every day on Windows. The Mac and Linux builds come out of the same release, but I haven't tried them myself yet. Issues and feedback are very welcome.

## What it does

- **Reads markdown properly.** GitHub-style tables and task lists, footnotes, emoji, math, syntax-highlighted code with a copy button, GitHub alerts (`> [!NOTE]`), and a `[TOC]` line that lists the headings. Frontmatter stays hidden, or shows as a small table if you turn that on.
- **Diagrams.** Mermaid diagrams render in place. Click one to open it full window, zoom and pan it, or save it as an SVG.
- **Outline** beside the text, with the section you're reading marked. Click a heading to jump there.
- **Tabs.** Opening a file that's already open just switches to it. The desktop app reopens the tabs you had last time, and lists recent files when nothing is open.
- **Live reload.** When something else changes the file (your editor, a script, a coding agent), glance updates in place, keeps your scroll position, and marks the parts that changed with a bar in the margin.
- **Quick edits.** A plain editor next to the preview, saving back to the same file. Drag the divider to give either side more room. Line endings and BOM stay exactly as they were.
- **Folders.** Open one for a file tree of its markdown. Relative images and links between notes work, and so do Obsidian's `[[wikilinks]]` and `![[picture.png]]`, found by name anywhere in the folder. The arrow keys flip through files without piling up tabs, and the filter box also searches inside the files.
- **Updates itself.** The desktop app downloads new versions in the background and shows a green button when one is ready. One click restarts into it.
- Find, text size, a narrower reading column, a theme that follows the system (or stays light or dark), and printing that gives you just the document. All of it is in Settings (`Ctrl+,`).

| Keys | |
| --- | --- |
| `Ctrl+O` | Open a file |
| `Ctrl+E` | Edit / preview |
| `Ctrl+S` | Save |
| `Ctrl+F` | Find |
| `Ctrl+Shift+O` | Outline |
| `Ctrl+=` `Ctrl+-` `Ctrl+0` | Text size |
| `Ctrl+P` | Print |
| `Ctrl+Tab` `Ctrl+W` | Next tab, close tab |
| `Ctrl+,` | Settings |

## Install

**[Download from the latest release](https://github.com/Sammy949/glance/releases/latest)**. On Windows that's `glance_<version>_x64-setup.exe`, about 5 MB. It installs just for you, so no admin prompt, and registers itself for `.md` files so you can make it the default from *Open with*.

It's small because it uses the WebView2 that already comes with Windows instead of shipping its own browser.

Windows will probably say **"Windows protected your PC"** first. glance isn't code-signed yet, and SmartScreen is cautious about new apps. Click **More info**, then **Run anyway**. If you'd rather build it yourself, see [CONTRIBUTING.md](CONTRIBUTING.md).

To remove it: Settings → Apps → glance → Uninstall.

There's also `glance_<version>_x64-portable.zip`: the same program without an installer, for machines that block them. Unzip it and run `glance.exe`. It doesn't update itself.

The same release has a `.dmg` for Apple silicon Macs and `.deb`, `.rpm` and `.AppImage` for Linux. They aren't signed either, so macOS will likely refuse to open the app the first time.

### From a terminal

The Windows installer puts glance on your PATH, so from a new terminal:

```
glance notes/plan.md
```

If glance is already open, the file opens in a new tab there. This is handy with coding agents: ask yours (in its instructions file, for example) to run `glance <file>` after it writes a plan, and keep glance open beside the terminal to watch it change.

- **Windows** (PowerShell, Command Prompt): works after install. Open a new terminal first.
- **WSL**: Windows programs need their `.exe` there, so add `alias glance=glance.exe` to your `~/.bashrc` (or `~/.zshrc`) once.
- **Linux**: the `.deb` and `.rpm` install `glance` to `/usr/bin`. With the AppImage, link it: `ln -s /path/to/glance_*.AppImage ~/.local/bin/glance`.
- **macOS**: `open -a glance plan.md` works as is. For a plain `glance` command, link the app's program once: `sudo ln -s /Applications/glance.app/Contents/MacOS/glance /usr/local/bin/glance`.

### In a browser

glance also runs as a web app in Chrome or Edge, works offline, and can be installed from the address bar. Each release includes `glance-web-<version>.tar.gz` for any static host. Opening folders and saving back to the same file need a Chromium browser. Elsewhere you can still read files and download an edited copy.

## Performance

How long glance takes to open a document, from page load, in headless Chromium on a 2019 laptop (Intel Core i7-8665U). Median of 5 runs, measured with [`scripts/bench.mjs`](scripts/bench.mjs):

| Document | First screen | Fully rendered | Longest freeze |
|---|---:|---:|---:|
| 20 KB (a long plan) | 534 ms | 534 ms | 118 ms |
| 1 MB | 518 ms | 1.3 s | 98 ms |
| 5 MB | 710 ms | 3.6 s | 124 ms |

Most of the first half second is glance itself loading. Parsing the 20 KB document takes about 5 ms. Documents over 256 KB are parsed in the background and shown in pieces, so the window keeps responding while the rest fills in. The desktop app also has to start WebView2, which isn't counted here.

| Download | Size |
|---|---:|
| Windows installer | 5.3 MB |
| macOS (Apple silicon) | 6.6 MB |
| Linux `.deb` | 8.2 MB |

## Privacy

- No account, no telemetry, no analytics.
- The only request glance makes on its own is the desktop app's update check: every few hours it asks GitHub for the latest release's `latest.json`, and downloads the new version if there is one. Turn it off in Settings → About and glance makes none at all. Updates are signed, and glance installs only what the signature checks out for.
- Remote images in a document stay blocked until you load them for that document.
- Files are read and saved where they are. Settings like theme and text size stay on your machine, and so does the desktop app's list of recent files and last open tabs.

## Why it looks like Peek

The renderer is a port of PowerToys Peek's markdown preview. Peek runs Markdig with a particular set of extensions and about 2 KB of CSS inside WebView2. glance maps the same extensions onto markdown-it and uses that CSS, so a file looks the same in both. Everything after that (tabs, editing, folders, the outline, diagrams) is new.

## Before v0.4

I went through what people ask for and complain about in markdown viewers: GitHub issues for PowerToys, Typora, MarkText, glow, Zed and VS Code, and recent Show HN threads. Mermaid was the top request almost everywhere, followed by an outline for long documents. The complaints were mostly about apps changing files they'd only opened, freezing on big files, and bloat.

So v0.4 added Mermaid, the outline, GitHub alerts, text size and printing, and fixed a bug where saving turned Windows line endings into Unix ones. Big files now parse in the background and render in pieces: even a 5 MB document shows its first screen in under a second (see [Performance](#performance)), and the window stays responsive while the rest fills in. The details are in [docs/research.md](docs/research.md).

## Docs

- [docs/research.md](docs/research.md): what people asked for and complained about, and what that changed
- [CONTRIBUTING.md](CONTRIBUTING.md): running it locally, desktop builds, releases, and the house rules
- [CONTEXT.md](CONTEXT.md): every decision so far and why
- [sample/showcase.md](sample/showcase.md): everything glance renders, in one file

## Credits

The rendering recipe and theme come from [PowerToys](https://github.com/microsoft/PowerToys) (MIT). glance is built on [markdown-it](https://github.com/markdown-it/markdown-it) and its plugins, [DOMPurify](https://github.com/cure53/DOMPurify), [highlight.js](https://github.com/highlightjs/highlight.js), [KaTeX](https://github.com/KaTeX/KaTeX), [Mermaid](https://github.com/mermaid-js/mermaid) and [Lucide](https://github.com/lucide-icons/lucide) icons, all vendored so nothing loads from a CDN. The desktop app is [Tauri](https://github.com/tauri-apps/tauri). See [LICENSE](LICENSE).

Not affiliated with Microsoft.

## License

[MIT](LICENSE)
