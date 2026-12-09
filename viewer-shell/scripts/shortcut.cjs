// Writes an "Agent Viewers" shortcut to the Start menu and the desktop, pointing at the release
// built by `npm run release`. Run: npm run shortcut
const { app, shell } = require('electron')
const { existsSync } = require('node:fs')
const { join } = require('node:path')

const NAME = 'Agent Viewers'
const root = join(__dirname, '..')
const folder = join(root, 'release', `${NAME}-${require(join(root, 'package.json')).version}-win-x64`)
const exe = join(folder, `${NAME}.exe`)
const targets = [
  join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  app.getPath('desktop'),
]

app.whenReady().then(() => {
  if (!existsSync(exe)) {
    console.error(`${exe} is not there yet. Run npm run release first.`)
    app.exit(1)
    return
  }
  for (const dir of targets) {
    const path = join(dir, `${NAME}.lnk`)
    const written = shell.writeShortcutLink(path, 'create', {
      target: exe,
      cwd: folder,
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
