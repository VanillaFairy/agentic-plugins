---
roles: implementer, test-author
---
# Editing files here

Working trees on this machine are CRLF (`core.autocrlf=true`). Edit with the Edit tool, which
keeps a file's line endings. A script that matches text across lines must read the file's
endings first (`s.includes('\r\n')`) and match and write the same ones, or it silently changes
nothing. `sed -i` and heredocs appended to an existing file break its endings. After any
scripted edit, `git diff` the file to confirm it landed.

Every `git commit` here may print `ERROR: Failed to parse repository information` once or twice.
That's a global hook announcing this isn't a PMI repo: noise. Confirm a commit by its
`[branch sha]` line or `git log -1`.
