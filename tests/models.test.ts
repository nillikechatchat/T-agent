import { describe, it, expect, vi } from 'vitest'
import { calculateCost, formatPricing, formatContextWindow, BADGE_STYLES } from '@/lib/models'

describe('calculateCost', () => {
  it('zero tokens should return 0 cost', () => {
    expect(calculateCost(0, 0, 1, 1)).toBe(0)
  })

  it('calculates cost from pricing per million tokens', () => {
    const cost = calculateCost(1000, 500, 1.0, 2.0)
    expect(cost).toBeCloseTo(0.002, 5)
  })

  it('handles large token counts', () => {
    const cost = calculateCost(1_000_000, 1_000_000, 1.5, 3.0)
    expect(cost).toBeCloseTo(4.5, 1)
  })

  it('zero pricing should yield zero cost', () => {
    expect(calculateCost(5000, 3000, 0, 0)).toBe(0)
  })
})

describe('formatPricing', () => {
  it('returns "免费" when both input and output pricing are 0', () => {
    expect(formatPricing({ input: 0, output: 0 })).toBe('免费')
  })

  it('formats non-zero pricing as yuan per M tokens', () => {
    expect(formatPricing({ input: 0.5, output: 1.5 })).toBe('¥0.5/¥1.5 per M')
  })
})

describe('formatContextWindow', () => {
  it('returns raw number for values under 1000', () => {
    expect(formatContextWindow(512)).toBe('512')
  })

  it('returns K format for thousands', () => {
    expect(formatContextWindow(4096)).toBe('4K')
  })

  it('returns M format for millions', () => {
    expect(formatContextWindow(1000000)).toBe('1M')
    expect(formatContextWindow(2000000)).toBe('2M')
  })

  it('handles fractional millions', () => {
    expect(formatContextWindow(1500000)).toBe('1.5M')
  })

  it('handles 0 correctly', () => {
    expect(formatContextWindow(0)).toBe('0')
  })
})

describe('BADGE_STYLES', () => {
  it('contains styles for all supported badge types', () => {
    expect(Object.keys(BADGE_STYLES)).toEqual(['new', 'hot', 'fast', 'reasoning', 'vision'])
  })

  it('each badge has label and className', () => {
    for (const [key, style] of Object.entries(BADGE_STYLES)) {
      expect(style).toHaveProperty('label')
      expect(style).toHaveProperty('className')
      expect(typeof style.label).toBe('string')
      expect(typeof style.className).toBe('string')
    }
  })
})
