# Task T11: The Settings dialog page

rigor: verify
size: ~26 turns (5 edit sites, 9 files)

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| implement | sonnet | high | a form with dirty tracking, per-field problems and four control kinds, matched to a mockup |
| review | opus | medium | |
| fix | sonnet | high | |
| re-review | opus | low | |

## References
- Read: `../shared/interfaces.md` § Preload API and § App start contract
- Read: `../knowledge/crlf-edits.md`
- Read: `../knowledge/drive-shell-window-by-hand.md`
- Read: `../knowledge/link-viewer-node-modules.md`
- Note: spec §7 (Settings dialog) in `docs/superpowers/specs/2026-12-08-viewer-shell-design.md`
  is what it does; `docs/superpowers/specs/2026-12-08-viewer-shell-settings-mockup.html` is how it
  looks: its markup, CSS tokens, sizes and copy. Read both whole before writing.

## Dependencies
- Depends on: T10 (the main-process handlers, the preload, `common/ui-api.ts`, `scripts/build.mjs`)
- Depended on by: —

## Scope
**Files:**
- Create: `viewer-shell/ui/dialog.html`, `viewer-shell/ui/dialog.tsx`, `viewer-shell/ui/dialog.css`
- Modify: `viewer-shell/scripts/build.mjs` (add `'dialog'` to `PAGES`)
- Read only: `viewer-shell/common/ui-api.ts`, `viewer-shell/common/contract.ts`, `viewer-shell/shell/config.ts` (`General`)

**BOUNDARY: you MUST NOT modify any file outside this list.** If a handler in `shell/main.ts`
looks wrong, report it; don't change it.

## What it is for
The Settings dialog the gear and `Ctrl+,` open, drawn over the whole window in a transparent view
of its own. The shell owns General and each viewer's Show and Folder rows; everything below them
comes from the viewer's own field descriptions, so a setting a viewer adds later appears here with
no change to this page.

## Positive Constraints (DO)
- **Look.** Port the mockup: its tokens, type, the 820×580 modal on a dimmed backdrop, the 216 px
  section rail, rows with label and hint on the left and the control on the right, the group
  headings, the footer, the unsaved-change rings and the red problem text. Replace the mockup's
  demo dark toggle with `@media (prefers-color-scheme: dark)` (the shell sets the theme).
  Leave out the mockup's own demo scaffolding (anything that only exists to show the mockup).
- **Data.** On load, `window.shell.loadSettings()`; until it answers, the dialog shows its frame
  with a quiet "Loading settings…" in the content.
- **Section rail.** General, then each viewer in the snapshot's order. A viewer entry shows a lamp
  in its colour (`tree`: the agent tree amber, `agentics`: the agentics green, any other id: the
  neutral text colour, all from the mockup's tokens; red when `failed`), its state in words with
  the version when ready (`Ready, 3.4.0`; `Starting`; `Installing`; `Failed`; `Server stopped`;
  `Hidden`), and the ring when the section has unsaved changes. At the rail's foot: the viewer
  shell's and Node's versions.
- **General.** As in spec §7 and the mockup: Theme (Windows / Light / Dark → `system` / `light` /
  `dark`), Open when I sign in to Windows, Reopen the pages I had open, Port, and the Server row:
  "Running for <h> h <m> min" from `hostStartedAt` (refreshed each minute; "Not running" when
  `null`), **Restart server** (`restartHost()`), **Open log** (`openLog()`).
- **A viewer section.** The shell-owned Tab group first: Show this tab, Folder with **Change…**
  (`pickFolder(dir)`; `null` keeps it). Then, only when the viewer's state is `ready`, its fields,
  under one heading per `group` in the order groups first appear:
  - `number`: a number input with `min`/`max` and the unit after it;
  - `folder` without `emptyLabel`: the path and **Change…**;
  - `folder` with `emptyLabel`: two radios, `emptyLabel` (with `emptyHint` under it) first, then
    `label` (with `hint`, and when chosen the path and **Change…**). Choosing the second with no
    path opens the picker at once; cancelling it leaves the first chosen;
  - `folders`: one row per path with **Remove**, and **Add folder…** (`pickFolder(null)`) when
    `canAdd`.
  When the state isn't `ready`, the fields are replaced by one line saying why, from the state:
  `hidden` → "Turn on Show this tab to change these settings."; `failed` → "<title> failed to
  start: <error>" and **Restart server**; `host-down` → "The server isn't running." and
  **Restart server**; `installing`/`starting` → "<title> is starting. Its settings appear when it's ready."
- **Changes.** Track each section's changes against the snapshot. Save sends one
  `SettingsChanges`: `general` with only the changed keys, and per viewer only what changed
  (`shown`, `dir`, and `values` with only the changed field keys). A number input that is empty or
  not a number sends `null` (the viewer answers with its problem).
- **Save.** Disabled while nothing changed or a save is running. `{ ok: true }` → `closeSettings()`.
  `{ ok: false, problems }` → stay open; each problem shows in red under its field (`key` matches a
  field key; key `''` shows at the top of that section; `general` problems in General); the
  section's ring stays; sections that were sent and are absent from `problems` saved, so they
  become clean against what was sent.
- **Footer.** Left: with no changes, "Saving a viewer's settings reloads its tab."; with changes,
  "<n> section(s) with unsaved changes" ("1 section with unsaved changes", "2 sections with
  unsaved changes"). Right: **Cancel** (`closeSettings()`) and **Save**.
- **Keyboard.** Focus starts on the General entry; the rail is a `role="tablist"`; the dialog is
  `role="dialog"` with `aria-modal="true"` and a label; Tab stays inside it. `Esc` is handled by
  the main process (it closes the dialog).
- `scripts/build.mjs`: add `'dialog'` to `PAGES`.

## Negative Constraints (DO NOT)
- Do NOT validate the viewers' fields beyond the input's own `min`/`max`: the viewer is the one
  owner of what's valid.
- Do NOT hard-code any viewer field, key or label: draw what `fields` describes.
- Do NOT modify `shell/main.ts`, the preload or `common/`.

## Implementation Steps

### Step 1: Read the spec's §7 and the mockup whole

### Step 2: Write `dialog.html`, `dialog.css`, `dialog.tsx`; add `'dialog'` to `PAGES`

### Step 3: Check it
- `cd viewer-shell && npm test` → `tsc --noEmit` clean, every test green.
- `npm run build` → `dist/dialog.html`, `dist/dialog.js`, `dist/dialog.css` exist.
- Launch `npx electron .` in the background for 20 s and check `host.log` shows no renderer
  errors from the dialog (open it with `Ctrl+,` if you can drive the window; you likely can't).
  Say in the report what you could and couldn't check; the orchestrator checks the look against
  the mockup by hand.

### Step 4: Commit
```bash
git add viewer-shell/ui/dialog.html viewer-shell/ui/dialog.tsx viewer-shell/ui/dialog.css viewer-shell/scripts/build.mjs
git commit -m "feat(viewer-shell): the Settings dialog"
```

## Acceptance Criteria
- [ ] `npm test` green; `npm run build` produces the three `dist/dialog.*` files
- [ ] the page draws General, then one section per viewer from the snapshot, in order
- [ ] viewer fields are drawn from `fields` only, under one heading per `group` in first-seen order
- [ ] `number`: a number input with `min`/`max` and its unit
- [ ] `folder` without `emptyLabel`: the path and **Change…**
- [ ] `folder` with `emptyLabel`: two radios, the empty choice first; choosing the second with no path opens the picker, and cancelling it keeps the first
- [ ] `folders`: a row per path with **Remove**, and **Add folder…** only when `canAdd`
- [ ] a viewer that isn't ready shows the line for its state instead of its fields
- [ ] Save sends only changed keys; problems show under their fields; the dialog closes only on `{ ok: true }`
- [ ] the footer text and the Save button's enabled state follow the changes
- [ ] colours, type, sizes and copy follow the mockup, light and dark
- [ ] No files outside Scope were modified
