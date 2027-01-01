import { describe, expect, it } from 'vitest'
import { escapeCsvCell } from '@/lib/csv'
import { paymentReceiptToCsv, paymentRecordsToCsv } from '@/lib/payments'
import { billingSummaryToCsv } from '@/lib/billing'

describe('safe CSV export', () => {
  it.each([
    ['=HYPERLINK("http://evil.test","click")', '"\'=HYPERLINK(""http://evil.test"",""click"")"'],
    ['=1+1', "'=1+1"],
    ['+cmd', "'+cmd"],
    ['-2+3', "'-2+3"],
    ['@SUM(A1:A9)', "'@SUM(A1:A9)"],
    ['\t=1', "'\t=1"],
    ['plain text', 'plain text'],
    ['2027-01-02', '2027-01-02'],
    ['a,b', '"a,b"'],
    ['a"b', '"a""b"'],
    ['line\nbreak', '"line\nbreak"'],
  ])('escapes %# safely', (input, expected) => {
    expect(escapeCsvCell(input)).toBe(expected)
  })

  it('neutralizes formula injection in user-controlled payment notes', () => {
    const record = {
      id: 'pay-1', userId: 'u1', provider: 'stripe', tradeNo: 'trade-1',
      outTradeNo: '', planId: 'pro', amount: 99, status: 'paid',
      createdAt: '2027-01-01T00:00:00Z', updatedAt: '',
      note: '=HYPERLINK("http://evil.test","open")',
    } as Parameters<typeof paymentRecordsToCsv>[0][number]
    const csv = paymentRecordsToCsv([record])
    const expectedCell = '\'=HYPERLINK(""http://evil.test"",""open"")'
    expect(csv).toContain(expectedCell)
    expect(paymentReceiptToCsv(record)).toContain(expectedCell)
  })

  it('keeps numeric billing columns intact', () => {
    const csv = billingSummaryToCsv({
      plan: null, userId: 'u1', month: '2027-01', runs: 1,
      inputTokens: 100, outputTokens: 50, totalTokens: 150, cost: 0.5,
      daily: [{ date: '2027-01-02', runs: 1, tokens: 150, cost: 0.5 }],
      generatedAt: '2027-01-01T00:00:00Z',
    })
    expect(csv).toContain('2027-01-02,1,150,0.5000')
    expect(csv).toContain('total,1,150,0.5000')
  })
})
