// 统一密码强度校验：至少 8 位，含字母与数字，且不能与用户名相同。
export function validatePasswordStrength(password: string, username: string): string | null {
  if (!password || password.length < 8) return '密码至少 8 位'
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return '密码必须同时包含字母和数字'
  if (password === username) return '密码不能与用户名相同'
  return null
}
