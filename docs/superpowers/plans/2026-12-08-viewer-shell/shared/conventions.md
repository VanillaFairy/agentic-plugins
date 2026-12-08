---
roles: implementer, test-author, auditor, reviewer
---
# Conventions

- TypeScript, ES modules, two-space indent, single quotes, no semicolons: match the file you
  are in. Imports carry the `.ts` extension. Erasable syntax only (no enums, no parameter
  properties, no namespaces): Node 26 runs the viewers' and the host's `.ts` directly.
- Dependencies pinned exactly, no `^` or `~`. Add none beyond what the task names.
- Comments only where the code can't say it: a short file header when the purpose isn't plain,
  a trap, a contract a type can't state. One or two lines.
- User-facing text: plain sentences, sentence case, says what happened and what to do. Errors
  name the file, entry or input they are about.
- Tests: vitest, `test/<module>.test.ts`. A test name says the behaviour in plain words. Fakes
  are a few lines of plain code, never mocks. Every server in a test listens on port 0 and reads
  its port back. Temp folders come from `mkdtempSync(join(tmpdir(), '<name>-'))` and are removed
  in `afterEach`.
- Assert what a call does. Derive expected values from the rule in the spec, not from what the
  code returns now. Don't pin an exact key set with `toEqual` on an object a correct
  implementation may extend: assert the keys you need.
- A viewer change bumps its `package.json` version once, in the task that finishes that viewer's
  part (T02 for agent tree, T05 for agentics), as its CLAUDE.md says. No other task bumps it.
