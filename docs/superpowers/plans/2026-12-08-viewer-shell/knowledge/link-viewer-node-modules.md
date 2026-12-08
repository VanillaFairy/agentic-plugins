# Link a worktree's viewer node_modules for a host hand check
```bash
# cmd /c mklink /J <worktree>\agent-tree-viewer\node_modules <main>\agent-tree-viewer\node_modules   (same for agentics-viewer)
# remove with: cmd /c rmdir <worktree>\agent-tree-viewer\node_modules   (removes the link only)
```
Notes: without them the host runs `npm install` in each viewer folder of the worktree. They are git-ignored.
