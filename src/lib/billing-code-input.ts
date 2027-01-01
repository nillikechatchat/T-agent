// ====================================================
// 邀请码 / 优惠码输入校验
//
// 消费方：/api/auth/register、/api/billing/promo、/api/admin/invites、/api/admin/promos
// 目标：限制码值字符集与长度，防止超长/畸形值进入 Setting key 或审计日志。
// ====================================================

const MAX_CODE_LENGTH = 64
const CODE_PATTERN = /^[A-Za-z0-9_-]+$/

export function isValidRedeemCode(value: unknown): value is string {
  return typeof value === 'string' &&
    value.trim().length >= 1 &&
    value.length <= MAX_CODE_LENGTH &&
    CODE_PATTERN.test(value)
}

export function normalizeRedeemCode(value: string): string {
  return value.trim().toUpperCase()
}
