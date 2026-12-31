// ====================================================
// 角色权限（RBAC）
//
// 背景：平台有三种角色（admin / user / viewer），但此前只有 admin 与非 admin 之分，
// viewer 实际权限与 user 完全相同 —— 管理员「分配只读账号」后对方依然可以
// 发起对话、跑任务、调工具、写数据，等于一个假功能。
//
// 策略：
// - viewer（访客）：只读。可以浏览界面、查看数据，但不能发起任何写操作。
// - user：正常读写自己的数据。
// - admin：全量（含系统设置、用户管理、模型服务商）。
//
// 执行点：`requireSession()` 是所有 /api 写路由的唯一收口点，
// 由它统一拒绝 viewer 的写请求；个别账号自助类写操作（改自己密码、
// 启用/禁用自己的 OTP、登出）通过 READ_ONLY_EXEMPT 豁免。
// ====================================================

/** 只读角色 */
export const READ_ONLY_ROLE = 'viewer'

/** 写操作 HTTP 方法 */
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * viewer 允许的写路由（仅影响账号自身、不触碰任何业务数据）。
 * 逐条精确匹配，避免用前缀豁免把相邻路由一并放过去。
 */
export const READ_ONLY_EXEMPT_PATHS = new Set([
  // 登出
  '/api/auth/logout',
  // 修改自己的密码
  '/api/auth/change-password',
  // 启用 / 禁用自己的 OTP（账号安全自助，不影响他人与业务数据）
  '/api/auth/otp/setup',
  '/api/auth/otp/enable',
  '/api/auth/otp/disable',
])

/** 角色是否只读 */
export function isReadOnlyRole(role: string | undefined | null): boolean {
  return role === READ_ONLY_ROLE
}

/** 角色是否为管理员 */
export function isAdminRole(role: string | undefined | null): boolean {
  return role === 'admin'
}

/**
 * 判断该请求是否应被只读角色拦截。
 * @param role 会话角色
 * @param method HTTP 方法
 * @param pathname 请求路径（不含查询串）
 */
export function isReadOnlyViolation(
  role: string | undefined | null,
  method: string,
  pathname: string
): boolean {
  if (!isReadOnlyRole(role)) return false
  if (!WRITE_METHODS.has(method.toUpperCase())) return false
  if (READ_ONLY_EXEMPT_PATHS.has(pathname)) return false
  return true
}

/** 只读角色被拦截时的统一响应体 */
export const READ_ONLY_MESSAGE = '当前账号为只读权限（访客），无法执行该操作'
