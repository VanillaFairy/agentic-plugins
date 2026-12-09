# viewer-shell: Agent Viewers

One desktop window, Agent Viewers, that shows the agent tree viewer and the agentics viewer as
tabs. The window starts one server for both and stops it when you close it.

## Build the release

`npm run release` builds `release\Agent Viewers-<version>-win-x64\` and a zip of it. The folder
carries everything it runs on: `Agent Viewers.exe`, its own Node, the server, and both viewers
with their pages built. It needs nothing installed and no repo, so unzip it anywhere and
double-click `Agent Viewers.exe`. Before zipping, the build starts the folder's own server
against its own viewers, so a release that would not start fails the build.

Viewer changes reach the window when you build the next release. A viewer's Folder in Settings
still wins over the copy inside, so you can point a tab at a repo checkout.

`npm run shortcut` makes an "Agent Viewers" shortcut in the Start menu and on the desktop,
pointing at the built release. Pin either to the taskbar. Windows may warn the first time you
start an unsigned exe from a zip: More info, then Run anyway.

## While working on the shell

`npm start` builds and opens the window from this folder. It runs the server on the `node` on
`PATH` (26 or later) and reads the viewers from `../agent-tree-viewer` and `../agentics-viewer`.

## Keys

| key | does |
|---|---|
| `Ctrl+1`, `Ctrl+2`, `Ctrl+Tab`, `Ctrl+Shift+Tab` | switch tabs |
| `F5` | reload the front tab |
| `Ctrl+Shift+R` | restart the server |
| `F12` | devtools for the front tab |
| `Ctrl+Shift+L` | open the server log |
| `Ctrl+,` | open Settings |
| `Esc` | close Settings |

## Settings

The gear in the tab bar (or `Ctrl+,`) opens Settings. General holds the theme, opening at
Windows sign-in, reopening the pages you had open, and the server port. Each viewer has its own
section: show or hide its tab, change its folder, and set whatever that viewer offers. A new
port, a shown tab or a changed folder takes effect by restarting the server.

## Where its files are

Under `%APPDATA%\viewer-shell\`: `settings.json`, `state.json` and `logs\` (`host.log` for this
run, `host.prev.log` for the one before). The release and `npm start` share them.

## Without the window

Each viewer still starts on its own with its own `start.bat`.

## When something is wrong

- **The port is taken.** The banner names the port. Change it in Settings, General.
- **The server won't start.** From `npm start`, check that Node 26 or later is on `PATH`, then
  press **Start again**. The log is `logs\host.log`; `Ctrl+Shift+L` opens it.
