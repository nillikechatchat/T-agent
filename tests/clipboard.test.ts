import { describe, expect, it, vi } from 'vitest'
import { copyMarkdownToClipboard } from '@/lib/clipboard'

describe('clipboard fallback', () => {
  it('uses navigator.clipboard when available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await copyMarkdownToClipboard('# hello')
    expect(writeText).toHaveBeenCalledWith('# hello')
    vi.unstubAllGlobals()
  })

  it('throws a helpful error when no clipboard API exists', async () => {
    vi.stubGlobal('navigator', {})
    await expect(copyMarkdownToClipboard('x')).rejects.toThrow('剪贴板')
    vi.unstubAllGlobals()
  })
})
