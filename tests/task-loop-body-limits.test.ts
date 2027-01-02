import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  taskLoop: {
    createTaskLoop: vi.fn(),
    startTaskLoop: vi.fn(),
    canAccessTaskLoop: vi.fn(),
    enqueueTaskLoopMessage: vi.fn(),
    isTaskLoopRunning: vi.fn(),
  },
  db: {
    taskLoopFindUnique: vi.fn(),
    workflowRunDeleteMany: vi.fn(),
  },
}))

vi.mock('@/lib/session-guard', () => ({
  requireSession: vi.fn().mockResolvedValue({
    ok: true,
    userId: 'user-1',
    username: 'alice',
    role: 'admin',
  }),
}))
vi.mock('@/lib/rate-limit', () => ({
  rateLimit: vi.fn().mockResolvedValue(null),
}))
vi.mock('@/lib/agent-access', () => ({
  requireAgentAccess: vi.fn().mockResolvedValue(true),
}))
vi.mock('@/lib/quota-response', () => ({
  enforceUsageQuota: vi.fn().mockResolvedValue({ ok: true }),
}))
vi.mock('@/lib/task-loop', () => ({
  createTaskLoop: mocks.taskLoop.createTaskLoop,
  startTaskLoop: mocks.taskLoop.startTaskLoop,
  canAccessTaskLoop: mocks.taskLoop.canAccessTaskLoop,
  enqueueTaskLoopMessage: mocks.taskLoop.enqueueTaskLoopMessage,
  isTaskLoopRunning: mocks.taskLoop.isTaskLoopRunning,
}))
vi.mock('@/lib/db', () => ({
  db: {
    taskLoop: { findUnique: mocks.db.taskLoopFindUnique },
    workflowRun: { deleteMany: mocks.db.workflowRunDeleteMany },
  },
}))

import { POST as createLoop } from '@/app/api/task-loops/route'
import { POST as steerLoop } from '@/app/api/task-loops/[id]/steer/route'
import { POST as resumeLoop } from '@/app/api/task-loops/[id]/resume/route'
import { POST as followUpLoop } from '@/app/api/task-loops/[id]/follow-up/route'
import { DELETE as deleteWorkflowRuns } from '@/app/api/workflows/runs/route'

const params = { params: Promise.resolve({ id: 'loop-1' }) }

function request(path: string, body: string) {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.taskLoop.createTaskLoop.mockResolvedValue('loop-1')
  mocks.taskLoop.startTaskLoop.mockResolvedValue(undefined)
  mocks.taskLoop.canAccessTaskLoop.mockResolvedValue(true)
  mocks.taskLoop.enqueueTaskLoopMessage.mockResolvedValue(undefined)
  mocks.taskLoop.isTaskLoopRunning.mockReturnValue(false)
  mocks.db.taskLoopFindUnique.mockResolvedValue({
    id: 'loop-1',
    agentId: 'agent-1',
    createdBy: 'user-1',
    status: 'paused',
  })
  mocks.db.workflowRunDeleteMany.mockResolvedValue({ count: 0 })
})

function prepareLoop(status: string) {
  mocks.taskLoop.isTaskLoopRunning.mockReturnValue(status === 'running')
  mocks.db.taskLoopFindUnique.mockResolvedValue({
    id: 'loop-1',
    agentId: 'agent-1',
    createdBy: 'user-1',
    status,
  })
}

function routes(): Array<[string, (req: NextRequest) => Promise<Response>]> {
  return [
    ['/api/task-loops', (req) => { prepareLoop('paused'); return createLoop(req) }],
    ['/api/task-loops/loop-1/steer', (req) => { prepareLoop('running'); return steerLoop(req, params) }],
    ['/api/task-loops/loop-1/resume', (req) => { prepareLoop('paused'); return resumeLoop(req, params) }],
    ['/api/task-loops/loop-1/follow-up', (req) => { prepareLoop('paused'); return followUpLoop(req, params) }],
    ['/api/workflows/runs', (req) => deleteWorkflowRuns(req)],
  ]
}

describe('task loop and workflow run request body limits', () => {
  it('rejects malformed JSON with 400 on all task loop write routes', async () => {
    for (const [path, handler] of routes()) {
      const res = await handler(request(path, '{'))
      expect(res.status, path).toBe(400)
    }
  })

  it('rejects oversized request bodies with 413', async () => {
    const big = JSON.stringify({ message: 'a'.repeat(1024 * 1024), agentId: 'agent-1' })
    for (const [path, handler] of routes()) {
      const res = await handler(request(path, big))
      expect(res.status, path).toBe(413)
    }
  })
})
