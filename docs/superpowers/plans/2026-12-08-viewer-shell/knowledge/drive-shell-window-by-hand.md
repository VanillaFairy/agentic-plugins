# Drive the shell window by hand without seeing it
```bash
# start with a debug port, read pages by id
node_modules/electron/dist/electron.exe . --remote-debugging-port=9333 &
curl -s http://127.0.0.1:9333/json                      # targets: chrome, one per viewer, dialog while open
# screenshot or evaluate in a target: node WebSocket to ws://127.0.0.1:9333/devtools/page/<id>
#   Runtime.evaluate (awaitPromise) and Page.captureScreenshot
# real key presses (CDP Input.dispatchKeyEvent does NOT reach main's before-input-event):
#   PowerShell: (New-Object -ComObject WScript.Shell).AppActivate(<pid>); [System.Windows.Forms.SendKeys]::SendWait('^2')
```
Notes: `nohup` is absent in Git Bash; start with `( cmd & )`. To start Electron with a changed PATH use PowerShell `Start-Process` with `$env:PATH` set. A docked devtools keeps keyboard focus; click the strip before the next shortcut. Windows `taskkill //im electron.exe` without `/F` closes the windowed process (the others report "only forcefully", which is fine).
