import { describe, expect, test } from 'vitest'
import { restorableUrl, viewerOrigin } from '../shell/restore.ts'

describe('restorableUrl', () => {
  test('a page on the tab’s own address reopens as it was', () => {
    const saved = 'http://tree.localhost:5180/session/abc?x=1#top'
    expect(restorableUrl(saved, 'tree', 5180)).toBe(saved)
  })
  test.each([
    ['undefined', undefined],
    ['not a url', 'not a url'],
    ['another viewer', 'http://agentics.localhost:5180/x'],
    ['another port', 'http://tree.localhost:5181/x'],
    ['another scheme', 'https://tree.localhost:5180/x'],
  ])('anything else falls back to the tab’s root: %s', (_name, saved) => {
    expect(restorableUrl(saved, 'tree', 5180)).toBe('http://tree.localhost:5180/')
  })
  test('a tab’s origin is its id under localhost on the port', () => {
    expect(viewerOrigin('tree', 5180)).toBe('http://tree.localhost:5180')
  })
})
