// ====================================================
// 用户名输入校验
//
// 消费方：POST /api/auth/register
// 目标：避免控制字符 / HTML / 纯空白或纯符号用户名污染 UI、日志与审计。
// ====================================================

const MIN_LENGTH = 2
const MAX_LENGTH = 32
const ALLOWED_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}_.-]*$/u

export interface UsernameValidationResult {
  ok: boolean
  value?: string
  error?: string
}

export function validateUsername(input: unknown): UsernameValidationResult {
  if (typeof input !== 'string') return { ok: false, error: '用户名必填' }
  const trimmed = input.trim()
  if (!trimmed) return { ok: false, error: '用户名必填' }
  if (trimmed.length < MIN_LENGTH || trimmed.length > MAX_LENGTH) {
    return { ok: false, error: '用户名长度需在 2-32 之间' }
  }
  if (!ALLOWED_PATTERN.test(trimmed)) {
    return { ok: false, error: '用户名只能包含中文、字母、数字、下划线、连字符或点，且不能以符号开头' }
  }
  return { ok: true, value: trimmed }
}
