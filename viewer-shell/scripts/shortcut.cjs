// Writes the "Viewer shell" shortcut to the Start menu and the desktop. Run: npm run shortcut
const { app, shell } = require('electron')
const { join } = require('node:path')

const shellDir = join(__dirname, '..')
const targets = [
  join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  app.getPath('desktop'),
]

app.whenReady().then(() => {
  for (const dir of targets) {
    const path = join(dir, 'Viewer shell.lnk')
    const written = shell.writeShortcutLink(path, 'create', {
      target: process.execPath,
      args: `"${shellDir}"`,
      cwd: shellDir,
      icon: join(shellDir, 'assets', 'icon.ico'),
      iconIndex: 0,
      appUserModelId: 'vanillafairy.viewer-shell',
      description: 'Agent tree viewer and agentics viewer in one window',
    })
    if (!written) {
      console.error(`Could not write the shortcut ${path}`)
      app.exit(1)
      return
    }
    console.log(path)
  }
  app.quit()
})
