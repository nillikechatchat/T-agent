import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    setting: {
      findUnique: mocks.findUnique,
      findMany: mocks.findMany,
      create: mocks.create,
      update: mocks.update,
    },
  },
}))

import {
  consumeInviteCode,
  createInviteCode,
  generateInviteCode,
  invitePrefKey,
  isInviteUsable,
  listInviteCodes,
  normalizeInviteCode,
  parseInviteValue,
  setInviteCodeDisabled,
} from '@/lib/invites'

const record = {
  code: 'ABCD2345',
  createdBy: 'admin1',
  maxUses: 2,
  usedCount: 0,
  expiresAt: null,
  note: '',
  createdAt: '2027-01-01T00:00:00.000Z',
}

describe('invite code helpers', () => {
  it('生成固定长度且可用的邀请码', () => {
    const code = generateInviteCode(8)
    expect(code).toHaveLength(8)
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/)
    expect(generateInviteCode()).toHaveLength(8)
  })

  it('规范化与存储键', () => {
    expect(normalizeInviteCode(' abcd2345 ')).toBe('ABCD2345')
    expect(invitePrefKey('abcd2345')).toBe('invite:ABCD2345')
  })

  it('解析邀请码记录并容错', () => {
    expect(parseInviteValue('abcd2345', JSON.stringify(record))?.code).toBe('ABCD2345')
    expect(parseInviteValue('x', 'not-json')).toBeNull()
  })

  it('可用性判断：用完 / 过期', () => {
    expect(isInviteUsable({ ...record })).toEqual({ ok: true })
    expect(isInviteUsable({ ...record, usedCount: 2 }).ok).toBe(false)
    expect(isInviteUsable({ ...record, expiresAt: '2020-01-01T00:00:00.000Z' }).reason).toBe('邀请码已过期')
  })
})

describe('invite persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('创建邀请码（跳过已存在的键）', async () => {
    mocks.findUnique.mockResolvedValueOnce({ id: 'exists' }).mockResolvedValue(null)
    mocks.create.mockResolvedValue({})
    const invite = await createInviteCode({ createdBy: 'admin1', maxUses: 3 })
    expect(invite.maxUses).toBe(3)
    expect(invite.usedCount).toBe(0)
    expect(mocks.create).toHaveBeenCalledTimes(1)
  })

  it('列出邀请码并按创建者过滤', async () => {
    mocks.findMany.mockResolvedValue([
      { key: 'invite:ABCD2345', value: JSON.stringify(record) },
      { key: 'invite:OTHER234', value: JSON.stringify({ ...record, code: 'OTHER234', createdBy: 'admin2' }) },
    ])
    const all = await listInviteCodes()
    expect(all).toHaveLength(2)
    const mine = await listInviteCodes('admin1')
    expect(mine).toHaveLength(1)
    expect(mine[0].code).toBe('ABCD2345')
  })

  it('消费邀请码并累加次数', async () => {
    mocks.findUnique.mockResolvedValue({ value: JSON.stringify(record) })
    mocks.update.mockResolvedValue({})
    const result = await consumeInviteCode('abcd2345')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.record.usedCount).toBe(1)
    expect(mocks.update).toHaveBeenCalledWith({
      where: {
        key: 'invite:ABCD2345',
        value: JSON.stringify(record),
      },
      data: {
        value: expect.stringContaining('"usedCount":1'),
      },
    })
  })

  it('消费冲突时重读最新次数，不超发邀请码', async () => {
    mocks.findUnique.mockReset()
    mocks.update.mockReset()
    const raw = JSON.stringify(record)
    const consumed = JSON.stringify({ ...record, usedCount: 1 })
    const exhausted = JSON.stringify({ ...record, usedCount: 2 })
    mocks.findUnique
      .mockResolvedValueOnce({ value: raw })
      .mockResolvedValueOnce({ value: exhausted })
      .mockResolvedValueOnce({ value: exhausted })
    mocks.update.mockImplementationOnce(async () => {
      throw Object.assign(new Error('concurrent update'), { code: 'P2025' })
    })
    const result = await consumeInviteCode('abcd2345')
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.findUnique).toHaveBeenCalledTimes(2)
    expect(result).toEqual({
      ok: false,
      reason: '邀请码已用完',
    })
  })

  it('不存在的邀请码被拒绝', async () => {
    mocks.findUnique.mockReset()
    mocks.findUnique.mockResolvedValue(null)
    const result = await consumeInviteCode('NOPE')
    expect(result).toEqual({ ok: false, reason: '邀请码不存在' })
  })

  it('用完的邀请码被拒绝', async () => {
    mocks.findUnique.mockResolvedValue({ value: JSON.stringify({ ...record, usedCount: 2 }) })
    const result = await consumeInviteCode('ABCD2345')
    expect(result).toEqual({ ok: false, reason: '邀请码已用完' })
  })

  it('停用的邀请码被拒绝，恢复后可消费', async () => {
    mocks.findUnique.mockResolvedValue({ value: JSON.stringify({ ...record, disabled: true }) })
    expect(await consumeInviteCode('ABCD2345')).toEqual({ ok: false, reason: '邀请码已停用' })

    mocks.update.mockClear()
    const restored = await setInviteCodeDisabled('ABCD2345', false)
    expect(restored?.disabled).toBe(false)
    expect(mocks.update).toHaveBeenCalledTimes(1)

    mocks.findUnique.mockResolvedValue({ value: JSON.stringify({ ...record, disabled: false }) })
    expect((await consumeInviteCode('ABCD2345')).ok).toBe(true)
  })
})
