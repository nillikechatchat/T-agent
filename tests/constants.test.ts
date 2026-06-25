import { describe, it, expect } from 'vitest'
import {
  FALLBACK_MODEL,
  MAX_TOKENS,
  MAX_FILE_SIZE,
  MAX_FILE_SIZE_LABEL,
  CONTEXT_WINDOW,
  MAX_MENTION_CHAIN,
  MAX_REPLY_AGENTS,
  GROUP_REPLY_MAX_CHARS,
  LRU_CACHE_MAX_SIZE,
  LRU_CACHE_TTL_MS,
  PROVIDER_CONFIG_CACHE_TTL,
  RATE_LIMIT_CHAT_PER_MIN,
  MESSAGE_HISTORY_LIMIT,
  APP_VERSION,
} from '@/lib/constants'

describe('constants 核心约束', () => {
  it('FALLBACK_MODEL 应为 glm-4.6', () => {
    expect(FALLBACK_MODEL).toBe('glm-4.6')
  })

  it('MAX_TOKENS 应为 4096', () => {
    expect(MAX_TOKENS).toBe(4096)
  })

  it('MAX_FILE_SIZE 应为 5MB（字节）', () => {
    expect(MAX_FILE_SIZE).toBe(5 * 1024 * 1024)
    expect(MAX_FILE_SIZE).toBe(5242880)
  })

  it('MAX_FILE_SIZE_LABEL 应为 5MB', () => {
    expect(MAX_FILE_SIZE_LABEL).toBe('5MB')
  })
})

describe('constants 群聊相关常量为正数', () => {
  it('CONTEXT_WINDOW 应为正数', () => {
    expect(CONTEXT_WINDOW).toBeGreaterThan(0)
  })

  it('MAX_MENTION_CHAIN 应为正数', () => {
    expect(MAX_MENTION_CHAIN).toBeGreaterThan(0)
  })

  it('MAX_REPLY_AGENTS 应为正数', () => {
    expect(MAX_REPLY_AGENTS).toBeGreaterThan(0)
  })

  it('GROUP_REPLY_MAX_CHARS 应为正数', () => {
    expect(GROUP_REPLY_MAX_CHARS).toBeGreaterThan(0)
  })
})

describe('constants 其他常量基本约束', () => {
  it('LRU_CACHE_MAX_SIZE 应为正数', () => {
    expect(LRU_CACHE_MAX_SIZE).toBeGreaterThan(0)
  })

  it('LRU_CACHE_TTL_MS 应为正数（毫秒）', () => {
    expect(LRU_CACHE_TTL_MS).toBeGreaterThan(0)
    expect(LRU_CACHE_TTL_MS).toBe(60 * 1000)
  })

  it('PROVIDER_CONFIG_CACHE_TTL 应为正数', () => {
    expect(PROVIDER_CONFIG_CACHE_TTL).toBeGreaterThan(0)
  })

  it('RATE_LIMIT_CHAT_PER_MIN 应为正数', () => {
    expect(RATE_LIMIT_CHAT_PER_MIN).toBeGreaterThan(0)
  })

  it('MESSAGE_HISTORY_LIMIT 应为正数', () => {
    expect(MESSAGE_HISTORY_LIMIT).toBeGreaterThan(0)
  })
})

describe('constants APP_VERSION semver 格式', () => {
  it('APP_VERSION 应符合 semver 格式 x.y.z', () => {
    // semver: 主版本.次版本.修订号（含可选预发布/build 元数据，此处仅校验核心三段）
    const semverRegex = /^\d+\.\d+\.\d+(?:[-+].+)?$/
    expect(APP_VERSION).toMatch(semverRegex)
  })

  it('APP_VERSION 三段均为数字', () => {
    const parts = APP_VERSION.split('.')
    expect(parts.length).toBeGreaterThanOrEqual(3)
    for (const part of parts.slice(0, 3)) {
      expect(Number.isInteger(Number(part))).toBe(true)
      expect(Number(part)).toBeGreaterThanOrEqual(0)
    }
  })
})
