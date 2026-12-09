// The badge of each agentics role, by the role's name. A role without a file here has no badge.

const URLS = import.meta.glob<string>('./role-icons/*.png', { eager: true, import: 'default' })

export function roleIcon(role: string): string | undefined {
  return URLS[`./role-icons/${role}.png`]
}

// The canvas draws a badge only once its image has loaded; `whenLoaded` says when they all have.
const IMAGES = new Map(
  Object.entries(URLS).map(([path, url]) => {
    const img = new Image()
    img.src = url
    return [path, img]
  }),
)

export function roleImage(role: string): HTMLImageElement | undefined {
  const img = IMAGES.get(`./role-icons/${role}.png`)
  return img?.complete && img.naturalWidth > 0 ? img : undefined
}

export const whenLoaded: Promise<unknown> = Promise.allSettled([...IMAGES.values()].map(img => img.decode()))
