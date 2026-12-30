import { describe, expect, it } from 'vitest'
import { evaluateUpdatePreflight } from '@/lib/updater'

const cleanUpdate = {
  branch: 'main',
  dirtyPaths: [],
  aheadCount: 0,
  behindCount: 2,
  schemaChanged: false,
}

describe('online update preflight', () => {
  it('allows a clean fast-forward on main without database changes', () => {
    expect(evaluateUpdatePreflight(cleanUpdate)).toEqual({
      allowed: true,
      code: 'allowed',
      message: '准备更新 2 个提交',
    })
  })

  it('refuses to overwrite uncommitted work', () => {
    const result = evaluateUpdatePreflight({
      ...cleanUpdate,
      dirtyPaths: ['src/app.ts', 'prisma/dev.db'],
    })
    expect(result.allowed).toBe(false)
    expect(result.code).toBe('dirty_worktree')
    expect(result.message).toContain('2 个未提交变更')
  })

  it('refuses to discard local commits or merge diverged history automatically', () => {
    expect(evaluateUpdatePreflight({ ...cleanUpdate, behindCount: 0, aheadCount: 1 }).code).toBe('up_to_date')
    expect(evaluateUpdatePreflight({ ...cleanUpdate, aheadCount: 1 }).code).toBe('diverged_history')
  })

  it('refuses unattended database schema upgrades before mutating the workspace', () => {
    const result = evaluateUpdatePreflight({ ...cleanUpdate, schemaChanged: true })
    expect(result.allowed).toBe(false)
    expect(result.code).toBe('database_changes')
  })

  it('only permits updates from the main branch', () => {
    expect(evaluateUpdatePreflight({ ...cleanUpdate, branch: 'feature/demo' }).code).toBe('branch_mismatch')
  })

  it('reports both up-to-date cases without confusing local commits for updates', () => {
    expect(evaluateUpdatePreflight({
      ...cleanUpdate,
      aheadCount: 0,
      behindCount: 0,
    })).toEqual({
      allowed: false,
      code: 'up_to_date',
      message: '当前已是最新版本',
    })
    expect(evaluateUpdatePreflight({
      ...cleanUpdate,
      aheadCount: 3,
      behindCount: 0,
    }).message).toContain('本地领先远程 3 个提交')
  })

  it('keeps preflight checks ordered before schema migration refusal', () => {
    expect(evaluateUpdatePreflight({
      ...cleanUpdate,
      branch: 'feature/demo',
      dirtyPaths: ['src/app.ts'],
      schemaChanged: true,
    }).code).toBe('branch_mismatch')
    expect(evaluateUpdatePreflight({
      ...cleanUpdate,
      dirtyPaths: ['src/app.ts'],
      schemaChanged: true,
    }).code).toBe('dirty_worktree')
    expect(evaluateUpdatePreflight({
      ...cleanUpdate,
      aheadCount: 1,
      behindCount: 2,
      schemaChanged: true,
    }).code).toBe('diverged_history')
  })
})
