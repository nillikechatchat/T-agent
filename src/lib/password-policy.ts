// 统一密码强度校验：8-512 位，含字母与数字，且不能与用户名相同。
const MAX_PASSWORD_LENGTH = 512

export function validatePasswordStrength(password: string, username: string): string | null {
  if (typeof password !== 'string' || password.length < 8) return '密码至少 8 位'
  if (password.length > MAX_PASSWORD_LENGTH) return '密码不能超过 512 位'
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return '密码必须同时包含字母和数字'
  if (password === username) return '密码不能与用户名相同'
  return null
}
