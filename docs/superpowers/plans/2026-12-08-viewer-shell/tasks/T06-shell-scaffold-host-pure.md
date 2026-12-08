# Task T06: viewer-shell project, shared types, and the host's router and boundary check

rigor: tdd
size: ~24 turns (11 edit sites, 2 files)

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| implement | sonnet | medium | |
| review | opus | medium | |
| fix | sonnet | medium | |
| re-review | opus | low | |

## References
- Read: `../shared/architecture.md` § Folders and § Module boundaries and § How the host runs and § How the shell is built
- Read: `../shared/interfaces.md` § Messages between shell and host and § The host's copy of the contract and § Host pure parts and § App start contract
- Read: `../knowledge/crlf-edits.md`

## Dependencies
- Depends on: —
- Depended on by: T07a, T08, T09 (they need the project and `common/`)

## Scope
**Files:**
- Create: `viewer-shell/package.json`, `viewer-shell/package-lock.json` (from `npm install`)
- Create: `viewer-shell/.gitignore`, `viewer-shell/tsconfig.json`, `viewer-shell/vitest.config.ts`
- Create: `viewer-shell/common/contract.ts`, `viewer-shell/common/messages.ts`
- Create: `viewer-shell/host/router.ts`, `viewer-shell/host/boundary.ts`
- Create: `viewer-shell/test/router.test.ts`, `viewer-shell/test/boundary.test.ts`

**BOUNDARY: you MUST NOT create or modify files outside `viewer-shell/`.**

## What it is for
`viewer-shell/` is a new project beside the two viewers: an Electron window (the shell) that runs
one Node process (the host) serving both viewers on one port. This task lays the project down and
the pieces the host decides with: which app a request goes to, and whether a loaded viewer
module is an app start this shell understands.

## Positive Constraints (DO)
- `package.json`, exactly:
  ```json
  {
    "name": "viewer-shell",
    "version": "1.0.0",
    "private": true,
    "type": "module",
    "main": "dist/main.cjs",
    "engines": { "node": ">=26" },
    "scripts": {
      "test": "tsc --noEmit && vitest run",
      "build": "node scripts/build.mjs",
      "start": "npm run build && electron .",
      "shortcut": "electron scripts/shortcut.cjs",
      "icon": "electron scripts/make-ico.cjs"
    },
    "dependencies": {
      "preact": "11.3.0"
    },
    "devDependencies": {
      "@types/node": "26.6.11",
      "electron": "45.6.1",
      "esbuild": "0.28.2",
      "typescript": "7.0.2",
      "vitest": "5.1.2"
    }
  }
  ```
  (The scripts it names arrive in T10; that's expected.) Run `npm install` in `viewer-shell/`
  and commit the lock file.
- `.gitignore`: `node_modules/` and `dist/`.
- `tsconfig.json`: the viewers' settings (`target` ES2024, `lib` ES2024 + DOM + DOM.Iterable,
  `module`/`moduleResolution` nodenext, `jsx` react-jsx, `jsxImportSource` preact, `strict`,
  `noEmit`, `allowImportingTsExtensions`, `erasableSyntaxOnly`, `verbatimModuleSyntax`,
  `skipLibCheck`, `types` `["node"]`), `include`: `common`, `host`, `shell`, `ui`, `test`,
  `vitest.config.ts`.
- `vitest.config.ts`: `include: ['test/**/*.test.ts']`, `environment: 'node'`.
- `common/contract.ts` and `common/messages.ts` exactly as in `interfaces.md`.
- `host/router.ts`, `route(req, port, apps)`:
  1. `host` = `req.host` lower-cased (`''` when absent).
  2. For each `id` in `apps`: when `host === \`${id}.localhost:${port}\``:
     an `origin` that is present and isn't `http://${id}.localhost:${port}` → `{ kind: 'forbidden' }`;
     else `apps.get(id)` true → `{ kind: 'app', id }`, false → `{ kind: 'not-ready', id }`.
  3. `host` is `localhost:${port}` or `127.0.0.1:${port}` and `path === '/health'` → `{ kind: 'health' }`.
  4. Anything else → `{ kind: 'not-found' }`.
- `host/boundary.ts`:
  - `checkModule(mod, file)`: `mod` is an object whose `startApp` is a function → `{ ok: true, startApp }`;
    else `{ ok: false, error: \`${file} does not export a startApp function\` }`.
  - `checkApp(value, file)`, in this order:
    1. not a non-null object → `` `${file}: startApp() returned ${value === null ? 'null' : typeof value}, not an app` ``;
    2. `contract !== CONTRACT` → `` `${file}: startApp() returned contract ${JSON.stringify(contract)}; this shell understands contract ${CONTRACT}` ``;
    3. collect every member that is missing or of the wrong type, in this order: `app` (string),
       `version` (string), `standaloneUrl` (string), `handle` (function), `settings` (object),
       `settings.fields` (function), `settings.save` (function), `close` (function). Any →
       `` `${file}: startApp() returned an app without ${names.join(', ')}` `` (a missing
       `settings` names `settings`, `settings.fields` and `settings.save`);
    4. else `{ ok: true, app: value as App }`.

## Negative Constraints (DO NOT)
- Do NOT import `node:*`, `electron` or anything with side effects in `router.ts`,
  `boundary.ts` or `common/`.
- Do NOT use enums, parameter properties or namespaces (Node runs these files directly).
- Do NOT add dependencies beyond the list.

## Implementation Steps

### Step 1: Lay down the project
Create `package.json`, `.gitignore`, `tsconfig.json`, `vitest.config.ts`; run `npm install` in
`viewer-shell/`. Create `common/contract.ts` and `common/messages.ts`.

### Step 2: Write the failing tests

```ts
// viewer-shell/test/router.test.ts
import { describe, expect, test } from 'vitest'
import { route } from '../host/router.ts'

const PORT = 5180
const apps = new Map([['tree', true], ['agentics', false]])
const r = (host: string | undefined, path = '/', origin?: string) => route({ host, origin, path }, PORT, apps)

describe('route', () => {
  test('a ready app gets its own requests', () => {
    expect(r('tree.localhost:5180', '/api/sessions')).toEqual({ kind: 'app', id: 'tree' })
  })
  test('an app that is not ready is named so the page can say why', () => {
    expect(r('agentics.localhost:5180')).toEqual({ kind: 'not-ready', id: 'agentics' })
  })
  test('host names are matched without regard to case', () => {
    expect(r('TREE.localhost:5180')).toEqual({ kind: 'app', id: 'tree' })
  })
  test('a page from the same app may call it', () => {
    expect(r('tree.localhost:5180', '/api/x', 'http://tree.localhost:5180')).toEqual({ kind: 'app', id: 'tree' })
  })
  test.each([
    ['http://evil.example'],
    ['http://agentics.localhost:5180'],
    ['http://tree.localhost:5181'],
    ['null'],
  ])('a page from %s may not call the tree app', (origin) => {
    expect(r('tree.localhost:5180', '/api/x', origin)).toEqual({ kind: 'forbidden' })
  })
  test('health answers on both local names', () => {
    expect(r('localhost:5180', '/health')).toEqual({ kind: 'health' })
    expect(r('127.0.0.1:5180', '/health')).toEqual({ kind: 'health' })
  })
  test.each([
    [undefined, '/'],
    ['localhost:5180', '/'],
    ['127.0.0.1:5180', '/api/health'],
    ['tree.localhost:5181', '/'],
    ['other.localhost:5180', '/'],
    ['tree.localhost', '/'],
    ['evil.example:5180', '/health'],
  ])('%s %s is not found', (host, path) => {
    expect(r(host, path)).toEqual({ kind: 'not-found' })
  })
})
```

```ts
// viewer-shell/test/boundary.test.ts
import { describe, expect, test } from 'vitest'
import { checkApp, checkModule } from '../host/boundary.ts'

const FILE = 'C:/x/server/app-start.ts'
const good = () => ({
  contract: 1, app: 'a', version: '1.0.0', standaloneUrl: 'http://127.0.0.1:1',
  handle: () => {}, settings: { fields: () => [], save: async () => [] }, close: async () => {},
})

describe('checkModule', () => {
  test('a module exporting startApp passes', () => {
    const startApp = async () => good()
    expect(checkModule({ startApp }, FILE)).toEqual({ ok: true, startApp })
  })
  test.each([[{}], [{ startApp: 'no' }], [null], [undefined]])('%j is refused, naming the file', (mod) => {
    const r = checkModule(mod, FILE)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain(FILE)
    expect(!r.ok && r.error).toContain('startApp')
  })
})

describe('checkApp', () => {
  test('a complete app passes as itself', () => {
    const app = good()
    const r = checkApp(app, FILE)
    expect(r.ok && r.app).toBe(app)
  })
  test('another contract is refused, naming both numbers', () => {
    const r = checkApp({ ...good(), contract: 2 }, FILE)
    expect(!r.ok && r.error).toContain('contract 2')
    expect(!r.ok && r.error).toContain('contract 1')
    expect(!r.ok && r.error).toContain(FILE)
  })
  test('the contract is checked before the members', () => {
    const r = checkApp({ contract: 2 }, FILE)
    expect(!r.ok && r.error).toContain('contract 2')
  })
  test.each([
    ['app', { app: undefined }, ['app']],
    ['version', { version: 1 }, ['version']],
    ['standaloneUrl', { standaloneUrl: undefined }, ['standaloneUrl']],
    ['handle', { handle: 'x' }, ['handle']],
    ['close', { close: undefined }, ['close']],
    ['settings.save', { settings: { fields: () => [] } }, ['settings.save']],
    ['settings', { settings: undefined }, ['settings', 'settings.fields', 'settings.save']],
    ['two members', { app: undefined, close: undefined }, ['app', 'close']],
  ])('a missing %s is named', (_name, patch, names) => {
    const r = checkApp({ ...good(), ...patch }, FILE)
    expect(r.ok).toBe(false)
    for (const n of names) expect(!r.ok && r.error).toContain(n)
    expect(!r.ok && r.error).toContain(FILE)
  })
  test.each([[null], [undefined], ['app'], [42]])('%j is not an app', (value) => {
    const r = checkApp(value, FILE)
    expect(!r.ok && r.error).toContain('not an app')
  })
})
```

### Step 3: Run them to see them fail
Run: `cd viewer-shell && npx vitest run`
Expected: FAIL, cannot find `../host/router.ts` and `../host/boundary.ts`.

### Step 4: Write `host/router.ts` and `host/boundary.ts`
By the rules in Positive Constraints.

### Step 5: Run them to see them pass
Run: `cd viewer-shell && npm test`
Expected: `tsc --noEmit` clean, all tests PASS.

### Step 6: Commit
```bash
git add viewer-shell
git commit -m "feat(viewer-shell): the project, shared types, and the host's router and boundary check"
```

## Acceptance Criteria
- [ ] `route` sends `<id>.localhost:<port>` to a ready app → test 'a ready app gets its own requests'
- [ ] `route` answers `not-ready` with the id for an app that isn't ready → test 'an app that is not ready is named so the page can say why'
- [ ] `route` matches host names case-insensitively → test 'host names are matched without regard to case'
- [ ] an Origin equal to the app's own address is allowed → test 'a page from the same app may call it'
- [ ] a foreign site's, another app's, another port's and the `null` Origin are forbidden → test 'a page from %s may not call the tree app'
- [ ] `/health` answers on `localhost:<port>` and `127.0.0.1:<port>` → test 'health answers on both local names'
- [ ] no Host, a local name off `/health`, another port, an unknown id, a missing port and a foreign host are not found → test '%s %s is not found'
- [ ] `checkModule` passes a module with a `startApp` function → test 'a module exporting startApp passes'
- [ ] `checkModule` refuses a module without one, naming the file → test '%j is refused, naming the file'
- [ ] `checkApp` passes a complete app as the same object → test 'a complete app passes as itself'
- [ ] another `contract` is refused naming both numbers and the file → test 'another contract is refused, naming both numbers'
- [ ] the contract is checked first → test 'the contract is checked before the members'
- [ ] each missing or mistyped member is named, all at once → test 'a missing %s is named'
- [ ] a non-object is 'not an app' → test '%j is not an app'
- [ ] `npm test` (with `tsc --noEmit`) is green; `package-lock.json` committed
- [ ] No files outside `viewer-shell/` were touched
