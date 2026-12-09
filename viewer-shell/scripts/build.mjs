// Bundles the shell into dist/: the Electron entries for Node, the pages for the browser.
import { build } from 'esbuild'
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const PAGES = ['chrome', 'dialog']

mkdirSync(dist, { recursive: true })

try {
  await build({
    entryPoints: { main: join(root, 'shell/main.ts'), preload: join(root, 'shell/preload.ts') },
    outdir: dist,
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'es2022',
    external: ['electron'],
    logLevel: 'warning',
  })
  await build({
    entryPoints: Object.fromEntries(PAGES.map((page) => [page, join(root, `ui/${page}.tsx`)])),
    outdir: dist,
    bundle: true,
    platform: 'browser',
    format: 'esm',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    logLevel: 'warning',
  })
  for (const page of PAGES) {
    for (const ext of ['html', 'css']) copyFileSync(join(root, `ui/${page}.${ext}`), join(dist, `${page}.${ext}`))
  }
} catch {
  process.exit(1) // esbuild has already printed the errors
}
