import { describe, expect, it } from 'vitest'
import {
  MAX_WORKSPACE_CONTENT_LENGTH,
  MAX_WORKSPACE_PATH_LENGTH,
  checkWorkspaceContent,
  checkWorkspacePath,
  checkWorkspaceQueryParamPath,
} from '@/lib/workspace-input'

describe('workspace input bounds', () => {
  it('accepts safe relative paths', () => {
    expect(checkWorkspacePath('snippets/snippet_1.ts')).toEqual({
      ok: true,
      path: 'snippets/snippet_1.ts',
    })
    expect(checkWorkspacePath(' output/result.json ')).toEqual({
      ok: true,
      path: 'output/result.json',
    })
  })

  it('rejects non-string, empty, control chars, oversized and dot segments', () => {
    expect(checkWorkspacePath(null).ok).toBe(false)
    expect(checkWorkspacePath('').ok).toBe(false)
    expect(checkWorkspacePath('   ').ok).toBe(false)
    expect(checkWorkspacePath('a\u0000b.txt').ok).toBe(false)
    expect(checkWorkspacePath('a'.repeat(MAX_WORKSPACE_PATH_LENGTH + 1)).ok).toBe(false)
    expect(checkWorkspacePath(`output/${'a'.repeat(129)}.txt`).ok).toBe(false)
    expect(checkWorkspacePath('./notes.md').ok).toBe(false)
    expect(checkWorkspacePath('output/../secret').ok).toBe(false)
  })

  it('bounds content to the shared file size limit', () => {
    expect(checkWorkspaceContent('hello')).toEqual({ ok: true, content: 'hello' })
    expect(checkWorkspaceContent(null).ok).toBe(false)
    expect(checkWorkspaceContent('a'.repeat(MAX_WORKSPACE_CONTENT_LENGTH + 1)).ok).toBe(false)
  })

  it('checks query path parameters consistently', () => {
    expect(checkWorkspaceQueryParamPath(null).ok).toBe(false)
    expect(checkWorkspaceQueryParamPath('').ok).toBe(false)
    expect(checkWorkspaceQueryParamPath('notes.md')).toEqual({ ok: true, path: 'notes.md' })
  })
})
