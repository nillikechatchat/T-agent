import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  secretFindMany: vi.fn(),
  secretCreate: vi.fn(),
  secretUpdate: vi.fn(),
  secretFindFirst: vi.fn(),
  secretDelete: vi.fn(),
  batchCount: vi.fn(),
  batchFindUnique: vi.fn(),
  batchCreate: vi.fn(),
  batchUpdate: vi.fn(),
  batchDeleteMany: vi.fn(),
  inboxUpsert: vi.fn(),
  inboxCreate: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalWebhookSecret: {
      findMany: mocks.secretFindMany,
      create: mocks.secretCreate,
      update: mocks.secretUpdate,
      findFirst: mocks.secretFindFirst,
      delete: mocks.secretDelete,
    },
    personalWebhookBatch: {
      count: mocks.batchCount,
      findUnique: mocks.batchFindUnique,
      create: mocks.batchCreate,
      update: mocks.batchUpdate,
      deleteMany: mocks.batchDeleteMany,
    },
    personalInboxItem: {
      upsert: mocks.inboxUpsert,
      create: mocks.inboxCreate,
    },
  },
}))

vi.mock('@/lib/crypto', () => ({
  encryptApiKey: (value: string) => `enc:${value}`,
  decryptApiKey: (value: string) => value.replace(/^enc:/, ''),
}))

import {
  createWebhookSecret,
  pruneWebhookBatches,
  receiveWebhook,
  signWebhookPayload,
  verifyWebhookSignature,
} from '@/lib/personal-webhooks'

describe('personal webhooks', () => {
  const secret = 'whsec_abcdef1234567890abcdef1234567890abcdef1234567890'

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.secretFindMany.mockResolvedValue([{ id: 'secret-1', secretEnc: `enc:${secret}`, lastUsedAt: null }])
    mocks.secretCreate.mockResolvedValue({
      id: 'secret-1',
      label: 'Webhook',
      prefix: 'whsec_abcdef',
      createdAt: new Date('2026-12-30T00:00:00.000Z'),
      lastUsedAt: null,
    })
    mocks.batchCount.mockResolvedValue(0)
    mocks.batchFindUnique.mockResolvedValue(null)
    mocks.batchCreate.mockResolvedValue({ id: 'batch-1' })
    mocks.batchUpdate.mockResolvedValue({ id: 'batch-1' })
    mocks.secretUpdate.mockResolvedValue({ id: 'secret-1' })
    mocks.batchDeleteMany.mockResolvedValue({ count: 2 })
    mocks.inboxUpsert.mockResolvedValue({ id: 'item-1', title: '来自邮件', externalId: 'batch:x:ext-1' })
    mocks.inboxCreate.mockResolvedValue({ id: 'item-2', title: '无外部 ID', externalId: null })
  })

  it('creates a secret with a prefixed token and masked display value', async () => {
    const created = await createWebhookSecret('personal-1', '邮件网关')

    expect(created.secret.startsWith('whsec_')).toBe(true)
    expect(created.secret.length).toBeGreaterThan(40)
    expect(created.masked).toContain('****')
    expect(mocks.secretCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        agentId: 'personal-1',
        label: '邮件网关',
      }),
    }))
  })

  it('verifies HMAC signatures and rejects tampering', () => {
    const body = JSON.stringify({ title: '会议提醒' })
    const signature = signWebhookPayload(secret, body)

    expect(verifyWebhookSignature(secret, body, signature)).toBe(true)
    expect(verifyWebhookSignature(secret, body, `sha256=${signature}`)).toBe(true)
    expect(verifyWebhookSignature(secret, `${body} `, signature)).toBe(false)
    expect(verifyWebhookSignature(secret, body, 'deadbeef')).toBe(false)
  })

  it('imports signed webhook items into the inbox idempotently', async () => {
    const body = JSON.stringify({
      batchId: 'mail-batch-1',
      items: [
        { externalId: 'msg-1', title: '来自邮件', sender: 'boss@example.com', priority: 'high' },
        { title: '', summary: 'missing title' },
      ],
    })
    const signature = signWebhookPayload(secret, body)

    const result = await receiveWebhook('personal-1', body, signature)

    expect(result.status).toBe('ok')
    if (result.status !== 'ok') throw new Error('unexpected status')
    expect(result.receipt.imported).toBe(1)
    expect(result.receipt.skipped).toBe(1)
    expect(mocks.inboxUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        agentId_source_externalId: {
          agentId: 'personal-1',
          source: 'webhook',
          externalId: 'batch:mail-batch-1:msg-1',
        },
      },
      create: expect.objectContaining({
        agentId: 'personal-1',
        source: 'webhook',
        externalId: 'batch:mail-batch-1:msg-1',
        title: '来自邮件',
        priority: 'high',
        sender: 'boss@example.com',
      }),
    }))
    expect(mocks.secretUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'secret-1' } }))
  })

  it('replays an already-processed batch without re-importing', async () => {
    mocks.batchFindUnique.mockResolvedValue({ id: 'batch-1', imported: 3, skipped: 1 })
    const body = JSON.stringify({ batchId: 'mail-batch-1', items: [{ title: '重复批次' }] })

    const result = await receiveWebhook('personal-1', body, signWebhookPayload(secret, body))

    expect(result.status).toBe('ok')
    if (result.status !== 'ok') throw new Error('unexpected status')
    expect(result.receipt).toEqual({ imported: 3, skipped: 1, items: [] })
    expect(mocks.inboxUpsert).not.toHaveBeenCalled()
    expect(mocks.batchCreate).not.toHaveBeenCalled()
  })

  it('rejects requests without a configured secret or with a bad signature', async () => {
    const body = JSON.stringify({ title: '会议提醒' })

    mocks.secretFindMany.mockResolvedValueOnce([])
    const noSecret = await receiveWebhook('personal-1', body, '')
    expect(noSecret.status).toBe('no_secret')

    const badSignature = await receiveWebhook('personal-1', body, 'not-a-valid-signature')
    expect(badSignature.status).toBe('invalid_signature')
    expect(mocks.inboxUpsert).not.toHaveBeenCalled()
  })

  it('rejects malformed payloads and oversized batches', async () => {
    const malformed = await receiveWebhook('personal-1', '{not-json', 'sha256=abc')
    expect(malformed.status).toBe('invalid_signature')

    const body = JSON.stringify({ items: Array.from({ length: 25 }, (_, index) => ({ title: `item-${index}` })) })
    const tooMany = await receiveWebhook('personal-1', body, signWebhookPayload(secret, body))
    expect(tooMany.status).toBe('invalid_payload')
  })

  it('rate limits excessive webhook traffic per agent', async () => {
    mocks.batchCount.mockResolvedValue(60)
    const body = JSON.stringify({ title: '会议提醒' })
    const result = await receiveWebhook('personal-1', body, signWebhookPayload(secret, body))

    expect(result.status).toBe('rate_limited')
    expect(mocks.inboxUpsert).not.toHaveBeenCalled()
  })

  it('prunes expired webhook batches', async () => {
    const removed = await pruneWebhookBatches(new Date('2026-12-30T00:00:00.000Z'))

    expect(removed).toBe(2)
    expect(mocks.batchDeleteMany).toHaveBeenCalledWith({
      where: { receivedAt: { lt: new Date('2026-11-30T00:00:00.000Z') } },
    })
  })
})
