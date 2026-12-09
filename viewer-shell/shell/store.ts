// The shell's small file chores. Node only, so vitest can run them without Electron.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function readText(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw err
  }
}

export function writeJsonAtomic(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  const temp = file + '.tmp'
  writeFileSync(temp, JSON.stringify(value, null, 2))
  renameSync(temp, file)
}

export function rotateLog(dir: string): string {
  mkdirSync(dir, { recursive: true })
  const current = join(dir, 'host.log')
  if (existsSync(current)) renameSync(current, join(dir, 'host.prev.log'))
  return current
}

export function tailLines(file: string, n: number): string {
  const text = readText(file)
  if (text === undefined) return ''
  const lines = text.split(/\r?\n/)
  if (lines[lines.length - 1] === '') lines.pop()
  return lines.slice(Math.max(lines.length - n, 0)).join('\n')
}
