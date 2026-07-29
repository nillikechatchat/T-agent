// 测试全局 setup
// Mock Prisma Client 避免真实 DB 依赖

import { vi } from 'vitest'

// Mock db 模块
vi.mock('@/lib/db', () => ({
  db: {
    agent: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
    },
    task: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    skill: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    agentSkill: {
      findMany: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
    },
    toolGuardRule: {
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    modelPricing: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    session: {
      findUnique: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    message: {
      findMany: vi.fn(),
      create: vi.fn(),
    },
    conversation: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    agentRun: {
      create: vi.fn(),
      findMany: vi.fn(),
    },
    streamCheckpoint: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
    taskLoop: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    subagentTask: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    mcpServer: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    observabilityTrace: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
    telemetrySpan: {
      create: vi.fn(),
      createMany: vi.fn(),
      findMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    telemetryExportJob: {
      create: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    observabilityPolicy: {
      findUnique: vi.fn(),
    },
    telemetryAggregateBucket: {
      upsert: vi.fn(),
    },
    sloAlert: {
      create: vi.fn(),
    },
    telemetryAccessAudit: {
      create: vi.fn(),
    },
    tokenOptimizationPolicy: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
    },
    tokenOptimizationRun: {
      create: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    tokenOptimizationFragment: {
      createMany: vi.fn(),
      findMany: vi.fn(),
    },
  },
}))

// Mock local-runtime 避免循环依赖
vi.mock('@/lib/local-runtime', () => ({
  localRuntime: {
    memory: {
      retrieve: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({ id: 'mock-memory-id' }),
      extractFromConversation: vi.fn().mockResolvedValue(undefined),
    },
    dream: {
      trigger: vi.fn().mockResolvedValue(undefined),
    },
  },
}))
