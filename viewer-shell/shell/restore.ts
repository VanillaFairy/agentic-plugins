export function viewerOrigin(id: string, port: number): string {
  return `http://${id}.localhost:${port}`
}

// A saved page reopens only on the tab's own origin; anything else starts at the tab's root.
export function restorableUrl(saved: string | undefined, id: string, port: number): string {
  const origin = viewerOrigin(id, port)
  if (saved !== undefined) {
    try {
      if (new URL(saved).origin === origin) return saved
    } catch {
      // not a URL: fall through to the root
    }
  }
  return `${origin}/`
}
