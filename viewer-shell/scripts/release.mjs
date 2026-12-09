// Builds the portable release: release/Agent Viewers-<version>-win-x64/ and a zip of it.
// The folder carries everything it runs on: Electron as "Agent Viewers.exe", the Node that runs this
// script as node.exe, the host, and both viewers with their pages built. Run: npm run release
import { packager } from '@electron/packager'
import { execFileSync, execSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const NAME = 'Agent Viewers'
const VIEWER_PARTS = ['server', 'shared', 'dist', 'package.json']   // all a viewer runs on: its server needs only Node's own modules
const SHELL_PARTS = ['dist', 'host', 'common', 'shell', 'assets']   // the host imports from shell/ and common/
const SMOKE_MS = 60_000

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
const pkg = readJson(join(root, 'package.json'))
const releaseDir = join(root, 'release')
const stage = join(releaseDir, '.stage')
const folderName = `${NAME}-${pkg.version}-win-x64`
const folder = join(releaseDir, folderName)
const zip = `${folder}.zip`

function run(command, cwd) {
  console.log(`> ${command}  (in ${cwd})`)
  execSync(command, { cwd, stdio: 'inherit' })   // through the shell, so npm resolves to npm.cmd
}

// ---- build

const viewers = readJson(join(root, 'viewers.json')).viewers.map((v) => ({ ...v, source: join(root, v.dir) }))
for (const v of viewers) run('npm run build', v.source)
run('node scripts/build.mjs', root)

// ---- stage the app folder

rmSync(releaseDir, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
for (const part of SHELL_PARTS) cpSync(join(root, part), join(stage, part), { recursive: true })
writeFileSync(join(stage, 'package.json'), JSON.stringify({ name: pkg.name, version: pkg.version, type: pkg.type, main: pkg.main }, null, 2))
writeFileSync(join(stage, 'viewers.json'), JSON.stringify({ viewers: viewers.map(({ id, title }) => ({ id, title, dir: `viewers/${id}` })) }, null, 2))
for (const v of viewers) {
  for (const part of VIEWER_PARTS) cpSync(join(v.source, part), join(stage, 'viewers', v.id, part), { recursive: true })
}
mkdirSync(join(stage, 'node'))
cpSync(process.execPath, join(stage, 'node', 'node.exe'))

// ---- package

const [built] = await packager({
  dir: stage,
  out: join(releaseDir, '.out'),
  name: NAME,
  executableName: NAME,
  platform: 'win32',
  arch: 'x64',
  electronVersion: readJson(join(root, 'node_modules', 'electron', 'package.json')).version,
  appVersion: pkg.version,
  icon: join(root, 'assets', 'icon.ico'),
  asar: false,   // node.exe runs the host and the viewers from these files, and it cannot read inside an asar
  prune: false,  // the stage holds no node_modules
  overwrite: true,
  win32metadata: { CompanyName: 'Vanilla Fairy', FileDescription: NAME, ProductName: NAME, InternalName: NAME, OriginalFilename: `${NAME}.exe` },
})
renameSync(built, folder)
rmSync(join(releaseDir, '.out'), { recursive: true, force: true })
rmSync(stage, { recursive: true, force: true })

// ---- check: the folder's own node.exe runs its own host and both viewers start

await smokeTest(join(folder, 'resources', 'app'))

// ---- zip

const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')   // Windows' bsdtar writes zips; Git's GNU tar does not
execFileSync(tar, ['-a', '-c', '-f', zip, '-C', releaseDir, folderName], { stdio: 'inherit' })
console.log(`\n${folder}\n${zip}`)

function smokeTest(appDir) {
  const apps = viewers.map((v) => ({ id: v.id, dir: join(appDir, 'viewers', v.id) }))
  const host = spawn(join(appDir, 'node', 'node.exe'), [join(appDir, 'host', 'main.ts'), '--prebuilt'], {
    cwd: appDir,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
  })
  let output = ''
  host.stdout.on('data', (d) => { output += d })
  host.stderr.on('data', (d) => { output += d })
  return new Promise((resolve, reject) => {
    const ready = new Set()
    const fail = (why) => {
      clearTimeout(timer)
      host.kill()
      reject(new Error(`The release's server check failed: ${why}\n${output}`))
    }
    const timer = setTimeout(() => fail(`not every viewer was ready within ${SMOKE_MS / 1000} s`), SMOKE_MS)
    host.on('message', (m) => {
      if (m.type === 'port-taken') fail('no free port')
      if (m.type !== 'app') return
      if (m.state === 'installing') fail(`${m.id} tried to install`)
      if (m.state === 'failed') fail(`${m.id} failed: ${m.error}`)
      if (m.state !== 'ready') return
      console.log(`check: ${m.id} ${m.version} ready`)
      ready.add(m.id)
      if (ready.size === apps.length) host.send({ type: 'stop' })
    })
    host.on('exit', (code) => {
      clearTimeout(timer)
      if (ready.size < apps.length) return fail(`the server exited with ${code}`)
      const strays = apps.filter((a) => existsSync(join(a.dir, 'node_modules')))
      if (strays.length) return fail(`a viewer grew a node_modules folder: ${strays.map((a) => a.id).join(', ')}`)
      resolve()
    })
    host.send({ type: 'start', port: 0, apps })
  })
}
