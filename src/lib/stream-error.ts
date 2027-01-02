// ====================================================
// 流式接口的客户端错误文案（服务端保留完整日志，前端只收受控提示）
// ====================================================

import { classifyLlmError } from '@/lib/llm-retry'

export interface SafeStreamError {
  message: string
  retryable: boolean
  retryAfter?: number
}

export function safeStreamError(error: unknown): SafeStreamError {
  const info = classifyLlmError(error)
  switch (info.category) {
    case 'rate_limit':
      return {
        message: '模型服务商限流，已自动尝试智能路由与重试，请稍后再试',
        retryable: true,
        retryAfter: info.retryAfterMs ? Math.ceil(info.retryAfterMs / 1000) : undefined,
      }
    case 'authentication':
      return { message: '模型服务商鉴权失败，请检查服务商 API Key 配置', retryable: false }
    case 'bad_request':
      return { message: '模型请求参数不合法，请调整输入或模型设置后重试', retryable: false }
    case 'billing':
      return { message: '模型服务商账户额度不足，请检查计费配置', retryable: false }
    case 'upstream_5xx':
      return { message: '模型服务商暂时不可用，请稍后重试', retryable: true }
    case 'network':
      return { message: '连接模型服务商失败，请检查网络或服务商地址', retryable: true }
    case 'timeout':
      return { message: '模型响应超时，请稍后重试', retryable: true }
    case 'aborted':
      return { message: '流式响应被中断，可发送“继续”恢复生成', retryable: false }
    default:
      return { message: '模型调用失败，请稍后重试', retryable: info.retryable }
  }
}
