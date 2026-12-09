// Builds assets/icon.ico (PNG-compressed entries) from assets/icon.png. Run: npm run icon
const { app, nativeImage } = require('electron')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')

const sizes = [16, 24, 32, 48, 256]
const assets = join(__dirname, '..', 'assets')

app.whenReady().then(() => {
  const source = nativeImage.createFromPath(join(assets, 'icon.png'))
  if (source.isEmpty()) {
    console.error('Could not read assets/icon.png')
    app.exit(1)
    return
  }
  const pngs = sizes.map((s) => source.resize({ width: s, height: s, quality: 'best' }).toPNG())
  const header = Buffer.alloc(6)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  let offset = 6 + 16 * sizes.length
  const entries = pngs.map((png, i) => {
    const e = Buffer.alloc(16)
    e[0] = sizes[i] % 256
    e[1] = sizes[i] % 256
    e.writeUInt16LE(1, 4)
    e.writeUInt16LE(32, 6)
    e.writeUInt32LE(png.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += png.length
    return e
  })
  writeFileSync(join(assets, 'icon.ico'), Buffer.concat([header, ...entries, ...pngs]))
  console.log('Wrote assets/icon.ico')
  app.quit()
})
