import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { requireAgentAccess } from '@/lib/agent-access'

describe('requireAgentAccess', () => {
  const findUnique = vi.mocked(db.agent.findUnique)

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should return the agent when the session user owns it', async () => {
    findUnique.mockResolvedValue({ id: 'agent-1', createdBy: 'user-1' } as never)

    await expect(requireAgentAccess('agent-1', { userId: 'user-1', role: 'user' }))
      .resolves.toEqual({ id: 'agent-1', createdBy: 'user-1' })
  })

  it('should return the agent for an administrator', async () => {
    findUnique.mockResolvedValue({ id: 'agent-1', createdBy: 'user-1' } as never)

    await expect(requireAgentAccess('agent-1', { userId: 'admin-1', role: 'admin' }))
      .resolves.toEqual({ id: 'agent-1', createdBy: 'user-1' })
  })

  it('should return null when a user requests another owner agent', async () => {
    findUnique.mockResolvedValue({ id: 'agent-1', createdBy: 'user-1' } as never)

    await expect(requireAgentAccess('agent-1', { userId: 'user-2', role: 'user' }))
      .resolves.toBeNull()
  })

  it('should return null when the agent is missing', async () => {
    findUnique.mockResolvedValue(null)

    await expect(requireAgentAccess('missing', { userId: 'user-1', role: 'user' }))
      .resolves.toBeNull()
  })
})
