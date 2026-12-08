# viewer-shell

One desktop window that shows the agent tree viewer and the agentics viewer as tabs. The window
starts one server for both and stops it when you close it.

## Start it

Double-click `start.bat`. It installs and builds first when needed, then opens the window and
leaves no console behind.

`npm run shortcut` makes a "Viewer shell" shortcut in the Start menu and on the desktop. Pin
either to the taskbar. The shortcuts start the window without rebuilding, so run `start.bat`
once after pulling changes to the shell.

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
run, `host.prev.log` for the one before).

## Without the window

Each viewer still starts on its own with its own `start.bat`.

## When something is wrong

- **The port is taken.** The banner names the port. Change it in Settings, General.
- **The server won't start.** Check that Node 26 or later is on `PATH`, then press **Start
  again**. The log is `logs\host.log`; `Ctrl+Shift+L` opens it.
