import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import {
  getCollabMode,
  setCollabMode,
  shouldConfirm,
  shouldConfirmForMode,
} from '@/lib/collab-mode'

describe('collaboration policy', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('defaults to exception-based confirmation when no config exists', async () => {
    vi.mocked(db.collabModeConfig.findUnique).mockResolvedValue(null)

    await expect(getCollabMode('agent-1')).resolves.toBe('on_exception')
    await expect(shouldConfirm('agent-1', {
      toolName: 'write_file', args: { path: 'a.ts' }, agentId: 'agent-1',
    })).resolves.toBe(true)
    await expect(shouldConfirm('agent-1', {
      toolName: 'read_file', args: { path: 'a.ts' }, agentId: 'agent-1',
    })).resolves.toBe(false)
  })

  it('confirm_each asks for every mutation but allows read-only tools', async () => {
    vi.mocked(db.collabModeConfig.findUnique).mockResolvedValue({ mode: 'confirm_each' } as never)

    await expect(shouldConfirm('agent-1', {
      toolName: 'memory_save', args: { content: 'x' }, agentId: 'agent-1',
    })).resolves.toBe(true)
    await expect(shouldConfirm('agent-1', {
      toolName: 'list_files', args: {}, agentId: 'agent-1', isReadOnly: true,
    })).resolves.toBe(false)
  })

  it('post_audit never blocks and setCollabMode persists the selected mode', async () => {
    vi.mocked(db.collabModeConfig.findUnique).mockResolvedValue({ mode: 'post_audit' } as never)

    await expect(shouldConfirm('agent-1', {
      toolName: 'shell', args: { command: 'pwd' }, agentId: 'agent-1',
    })).resolves.toBe(false)

    await setCollabMode('agent-1', 'confirm_each')
    expect(db.collabModeConfig.upsert).toHaveBeenCalledWith({
      where: { agentId: 'agent-1' },
      create: { agentId: 'agent-1', mode: 'confirm_each' },
      update: { mode: 'confirm_each' },
    })
  })

  it('full_access never blocks and request-level mode overrides stored config', async () => {
    const action = {
      toolName: 'shell',
      args: { command: 'ls' },
      agentId: 'agent-1',
    }
    vi.mocked(db.collabModeConfig.findUnique).mockResolvedValue({
      mode: 'confirm_each',
    } as never)

    expect(shouldConfirmForMode('full_access', action)).toBe(false)
    await expect(shouldConfirm('agent-1', action, 'full_access')).resolves.toBe(false)

    await setCollabMode('agent-1', 'full_access')
    expect(db.collabModeConfig.upsert).toHaveBeenCalledWith({
      where: { agentId: 'agent-1' },
      create: { agentId: 'agent-1', mode: 'full_access' },
      update: { mode: 'full_access' },
    })
  })
})
