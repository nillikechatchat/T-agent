// ====================================================
// 系统设置批量更新输入校验
//
// 消费方：PUT /api/settings
// 目标：拒绝非字符串 / 超长值 / 非法枚举 / 越界温度与条数，
//       避免脏值进入 Setting 后影响模型解析、通知过滤与智能体创建。
// ====================================================

const MAX_SETTING_VALUE_LENGTH = 4000
const MAX_DEFAULT_MODEL_LENGTH = 200

const THEME_VALUES = new Set(['light', 'dark', 'system'])
const BOOLEAN_VALUES = new Set(['true', 'false'])

export type SettingsValidationResult =
  | { ok: true; value: Record<string, string> }
  | { ok: false; error: string }

export function validateSettingsInput(input: unknown): SettingsValidationResult {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'settings 对象必填' }
  }
  const entries = Object.entries(input as Record<string, unknown>)
  const result: Record<string, string> = {}
  for (const [key, raw] of entries) {
    if (typeof raw !== 'string') return { ok: false, error: `配置项 ${key} 的值必须是字符串` }
    if (raw.length > MAX_SETTING_VALUE_LENGTH) {
      return { ok: false, error: `配置项 ${key} 的值过长` }
    }
    if (key === 'general.theme' && !THEME_VALUES.has(raw)) {
      return { ok: false, error: 'general.theme 必须是 light、dark 或 system' }
    }
    if ((key === 'notify.taskDone' || key === 'notify.error') && !BOOLEAN_VALUES.has(raw)) {
      return { ok: false, error: `${key} 必须是 true 或 false` }
    }
    if (key === 'agent.defaultTemperature') {
      const temperature = Number(raw)
      if (!raw.trim() || !Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
        return { ok: false, error: 'agent.defaultTemperature 必须是 0 到 2 之间的数字' }
      }
    }
    if (key === 'data.maxResults') {
      const parsed = Number(raw)
      if (!raw.trim() || !Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
        return { ok: false, error: 'data.maxResults 必须是 1 到 100 之间的整数' }
      }
    }
    if (key === 'general.defaultModel' && raw.length > MAX_DEFAULT_MODEL_LENGTH) {
      return { ok: false, error: 'general.defaultModel 过长' }
    }
    result[key] = raw
  }
  return { ok: true, value: result }
}
