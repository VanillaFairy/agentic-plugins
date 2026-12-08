// An app whose start always throws.
export const CONTRACT = 1

export async function startApp(): Promise<never> {
  throw new Error('broken on purpose')
}
