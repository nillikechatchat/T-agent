// ====================================================
// 安全的 CSV 单元格转义（防止分隔符破坏与表格公式注入）
//
// 所有对外导出的 CSV 都应通过 escapeCsvCell 处理单元格：
// - 逗号、引号、CR/LF 按 RFC 4180 加引号并双写引号
// - 以 = + - @ Tab CR 起头的内容前置单引号，避免 Excel / Sheets 执行公式
// ====================================================

const FORMULA_PREFIX = /^[=+\-@\t\r]/

export function escapeCsvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (FORMULA_PREFIX.test(text)) text = `'${text}`
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}
