import { describe, expect, it } from 'vitest'
import { validateUsername } from '@/lib/username'

describe('username validation', () => {
  it.each([
    'alice', 'admin_user', '张三', 'user-name', 'user.name',
  ])('accepts %s', (name) => {
    expect(validateUsername(name).ok).toBe(true)
  })

  it.each([
    ['a', '用户名长度需在 2-32 之间'],
    ['x'.repeat(33), '用户名长度需在 2-32 之间'],
    ['<script>', '用户名只能包含中文、字母、数字、下划线、连字符或点，且不能以符号开头'],
    ['_hidden', '用户名只能包含中文、字母、数字、下划线、连字符或点，且不能以符号开头'],
    ['bad\u0000name', '用户名只能包含中文、字母、数字、下划线、连字符或点，且不能以符号开头'],
    ['   ', '用户名必填'],
    [123, '用户名必填'],
  ])('rejects %#', (input, expected) => {
    const result = validateUsername(input)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toBe(expected)
  })
})
