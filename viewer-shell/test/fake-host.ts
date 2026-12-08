// Stands in for the real host in host-process tests: node test/fake-host.ts <obedient|stubborn|crash>
import { spawn } from 'node:child_process'

const mode = process.argv[2]
console.log('out line')
console.error('err line')

if (mode === 'stubborn') {
  const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: true })
  console.log(`grandchild ${grandchild.pid}`)
}

process.on('message', (m: { type: string; port?: number }) => {
  if (m.type === 'start') {
    if (mode === 'obedient') process.send!({ type: 'listening', port: m.port })
    if (mode === 'crash') process.exit(3)
  }
  if (m.type === 'stop' && mode === 'obedient') process.exit(0)
})
