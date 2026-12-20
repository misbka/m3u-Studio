# M3U Studio

![](https://i.ibb.co/BH7MX97K/Captura-de-tela-2026-12-20-112252.png)

M3U/M3U8 playlist editor for IPTV, built with Electron. Features a modern dark interface and a virtualized list designed to handle large playlists without slowing down your system.

## Features

- Open multiple `.m3u`/`.m3u8` files (replace or merge), using the button, the `Ctrl+O` shortcut, or by dragging files into the window.
- Edit channels: name, group, URL, `tvg-id`, `tvg-name`, `tvg-logo`, duration, extra attributes, and additional lines.
- Manage groups: create, rename, delete, reorder by dragging, and move channels between groups.
- Search across all groups, multi-selection (`Ctrl`/`Shift`), and bulk renaming with preview and numbering.
- Stream checking with per-channel status indicators (OK, timeout, error, etc.).
- Sort by name or status.
- Edit the `#EXTM3U` header (e.g., `url-tvg`).
- Save `.m3u` files, import/export projects in JSON format, and automatically back up data before clearing it.
- Automatic app state saving.
- **Languages:** Portuguese (Brazil), English, and Spanish, available in Settings.
- **VLC:** Set the path to `vlc.exe` in Settings and double-click a channel to open it in VLC.
- **Logo:** A button next to the `tvg-logo` field searches Google Images in your browser for `"<channel name> logo png"`.

## Requirements

- Windows 10/11 (x64)
- [Node.js](https://nodejs.org/) 18 or later
- VLC (optional, for opening channels with a double-click)

## How to Run

```bash
npm install
npm start
```

## Building the Installer

```bash
npm run dist
```

The files are generated in the `dist/` directory:

- `M3U-Studio-Setup-1.0.0.exe` — installer (NSIS)
- `M3U-Studio-Portable-1.0.0.exe` — portable version

## Project Structure

```text
main.js          main process (windows, files, VLC, stream checking)
preload.js       secure bridge between the renderer and the main process
src/index.html   interface
src/styles.css   theme and layout
src/parser.js    M3U/M3U8 parsing and writing
src/i18n.js      translations (pt-BR, en, es)
src/app.js       interface logic
build/icon.png   app icon
```

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+O` | Open playlist |
| `Ctrl+S` | Save M3U |
| `Ctrl+F` | Search channels |
| Double-click a channel | Open in VLC |

## License

MIT
