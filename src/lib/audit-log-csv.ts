// ====================================================
// 审计日志 CSV 导出（含 UTF-8 BOM，Excel 可直接打开）
// ====================================================

export interface AuditLogCsvRow {
  createdAt: string | Date
  action: string
  userId?: string
  agentId?: string
  resource?: string
  ipAddress?: string
  userAgent?: string
  details?: string
}

/** 登录与验证码类失败事件（审计页「仅失败事件」与导出共用） */
export const AUDIT_FAILURE_ACTIONS = [
  'auth.login.failed',
  'auth.login.rate_limited',
  'auth.login.locked',
  'auth.otp.failed',
] as const

const FORMULA_PREFIX = /^[=+\-@\t\r]/

function csvCell(value: string | null | undefined): string {
  let text = value === null || value === undefined ? '' : String(value)
  // 防止表格软件把用户可控内容当公式执行（CSV 注入）
  if (FORMULA_PREFIX.test(text)) text = `'${text}`
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

function row(cells: Array<string | null | undefined>): string {
  return cells.map(csvCell).join(',')
}

function actionGroup(action: string): string {
  const prefix = action.split('.')[0]
  switch (prefix) {
    case 'auth': return '认证'
    case 'user': return '用户'
    case 'account': return '账号'
    case 'billing': return '计费'
    case 'payment': return '支付'
    case 'invoice': return '发票'
    case 'backup': return '备份'
    case 'agent': return '智能体'
    case 'evolution': return '进化'
    case 'provider': return '服务商'
    case 'route': return '路由'
    case 'system': return '系统'
    default: return '其他'
  }
}

function formatTime(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString()
}

export function auditLogsToCsv(rows: AuditLogCsvRow[]): string {
  const lines: string[] = []
  lines.push(row(['时间(UTC)', '动作', '类别', '操作者ID', '智能体ID', '资源', 'IP', 'User-Agent', '详情']))
  for (const item of rows) {
    lines.push(row([
      formatTime(item.createdAt),
      item.action,
      actionGroup(item.action),
      item.userId,
      item.agentId,
      item.resource,
      item.ipAddress,
      item.userAgent,
      item.details,
    ]))
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
