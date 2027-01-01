import { promises as fs } from 'fs'
import os from 'os'
import path from 'path'
import { describe, expect, it } from 'vitest'
import {
  checkUpdate,
  evaluateUpdatePreflight,
  probeStagedReleaseHealth,
  verifyStagedReleaseBoot,
} from '@/lib/updater'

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

describe('online update check version reporting', () => {
  it('reports the workspace package version as currentVersion instead of the hardcoded APP_VERSION', async () => {
    const status = await checkUpdate()
    const pkg = JSON.parse(await fs.readFile(path.join(process.cwd(), 'package.json'), 'utf8')) as { version: string }

    expect(status.currentVersion).toBe(pkg.version)
    if (status.error) {
      // 离线或远程不可达时仍应返回本地版本，便于界面展示真实当前版本
      expect(status.remoteVersion).toBe(pkg.version)
    } else {
      expect(typeof status.currentCommit).toBe('string')
    }
  })
})

describe('staged release health probe', () => {
  it('retries until the staged build answers 2xx', async () => {
    const statuses = [503, 500, 200]
    let call = 0
    const fetchImpl = (async () => {
      const status = statuses[call] ?? 503
      call += 1
      return new Response('{}', { status })
    }) as unknown as typeof fetch

    const result = await probeStagedReleaseHealth({
      url: 'http://127.0.0.1:1/api/health',
      attempts: 5,
      intervalMs: 0,
      requestTimeoutMs: 50,
      fetchImpl,
      sleepImpl: async () => {},
    })

    expect(result).toEqual({
      ok: true,
      reasonCode: 'healthy',
      attempts: 3,
      status: 200,
    })
    expect(call).toBe(3)
  })

  it('reports the last unhealthy status when the build never becomes healthy', async () => {
    const fetchImpl = (async () => new Response('{}', { status: 503 })) as unknown as typeof fetch

    const result = await probeStagedReleaseHealth({
      url: 'http://127.0.0.1:1/api/health',
      attempts: 3,
      intervalMs: 0,
      requestTimeoutMs: 50,
      fetchImpl,
      sleepImpl: async () => {},
    })

    expect(result.ok).toBe(false)
    expect(result.reasonCode).toBe('unhealthy_status')
    expect(result.status).toBe(503)
    expect(result.attempts).toBe(3)
    expect(result.error).toContain('HTTP 503')
  })

  it('reports connection failures instead of hanging', async () => {
    const fetchImpl = (async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:21000')
    }) as unknown as typeof fetch

    const result = await probeStagedReleaseHealth({
      url: 'http://127.0.0.1:1/api/health',
      attempts: 2,
      intervalMs: 0,
      requestTimeoutMs: 50,
      fetchImpl,
      sleepImpl: async () => {},
    })

    expect(result.ok).toBe(false)
    expect(result.reasonCode).toBe('request_failed')
    expect(result.attempts).toBe(2)
    expect(result.error).toContain('ECONNREFUSED')
  })

  it('accepts any 2xx response as a live staged build', async () => {
    const fetchImpl = (async () => new Response(null, { status: 204 })) as unknown as typeof fetch

    const result = await probeStagedReleaseHealth({
      url: 'http://127.0.0.1:1/api/health',
      attempts: 2,
      intervalMs: 0,
      requestTimeoutMs: 50,
      fetchImpl,
      sleepImpl: async () => {},
    })

    expect(result.ok).toBe(true)
    expect(result.status).toBe(204)
    expect(result.attempts).toBe(1)
  })
})

describe('staged release boot verification', () => {
  it('reports a missing standalone server instead of claiming success', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tagent-update-'))
    try {
      const result = await verifyStagedReleaseBoot(dir)
      expect(result.ok).toBe(false)
      expect(result.reasonCode).toBe('missing_standalone_server')
      expect(result.detail).toContain('standalone server missing')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('can be skipped explicitly for constrained environments', async () => {
    const previous = process.env.TAGENT_UPDATE_HEALTHCHECK
    process.env.TAGENT_UPDATE_HEALTHCHECK = '0'
    try {
      const result = await verifyStagedReleaseBoot(process.cwd())
      expect(result).toEqual({
        ok: true,
        reasonCode: 'disabled_by_env',
        attempts: 0,
        detail: 'disabled_by_env',
      })
    } finally {
      if (previous === undefined) delete process.env.TAGENT_UPDATE_HEALTHCHECK
      else process.env.TAGENT_UPDATE_HEALTHCHECK = previous
    }
  })
})
