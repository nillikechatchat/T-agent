// ====================================================
// A2A Client — 发现远程 Agent + 委派任务 + 接收结果
// 通过 HTTP 调用远程 A2A Server 的 Agent Card 和 Task 端点
// ====================================================

import type {
  AgentCard,
  A2ATaskHandle,
  A2ATaskStatus,
  A2ATaskState,
  A2AEvent,
  A2ATaskSendParams,
} from './types'
import { parseAgentCard } from './agent-card'
import { getTaskManager } from './task-manager'
import { createProtocolSpan, scheduleTelemetryExport } from '@/lib/telemetry-exporter'
import { createTraceContext, getTraceContext, injectTraceHeaders } from '@/lib/trace-context'

export class A2AClient {
  private card: AgentCard | null = null
  private cardUrl: string
  private callerToken?: string

  constructor(cardUrl: string, callerToken?: string) {
    this.cardUrl = cardUrl.replace(/\/$/, '')
    this.callerToken = callerToken
  }

  private async fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 10_000): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await fetch(url, { ...init, signal: controller.signal })
    } finally {
      clearTimeout(timer)
    }
  }

  private get authHeaders(): HeadersInit {
    return this.callerToken ? { Authorization: `Bearer ${this.callerToken}` } : {}
  }

  private getTaskEndpoint(taskId = ''): string {
    if (!this.card) throw new Error('Agent Card 未加载')
    const cardUrl = new URL(this.card.url)
    const baseUrl = `${cardUrl.protocol}//${cardUrl.host}/api/a2a/tasks${taskId ? `/${taskId}` : ''}`
    const agentId = cardUrl.searchParams.get('agentId')
    return agentId ? `${baseUrl}?agentId=${encodeURIComponent(agentId)}` : baseUrl
  }

  async discover(): Promise<AgentCard> {
    const response = await this.fetchWithTimeout(this.cardUrl)
    if (!response.ok) {
      throw new Error(`Agent Card 获取失败: ${response.status}`)
    }
    const data = await response.json()
    const card = parseAgentCard(data)
    if (!card) {
      throw new Error('Agent Card 格式无效')
    }
    this.card = card
    return card
  }

  getAgentCard(): AgentCard | null {
    return this.card
  }

  async sendTask(params: A2ATaskSendParams): Promise<A2ATaskHandle> {
    if (!this.card) {
      await this.discover()
    }

    const jsonRpcBody = {
      jsonrpc: '2.0',
      id: params.id || `req_${Date.now()}`,
      method: 'tasks/send',
      params: {
        id: params.id,
        sessionId: params.sessionId,
        message: params.message,
        acceptedOutputModes: params.acceptedOutputModes || ['text'],
        ...(params.metadata && { metadata: params.metadata }),
      },
    }

    const startedAt = Date.now()
    const context = getTraceContext() ?? createTraceContext()
    const event = createProtocolSpan({
      traceId: context.traceId,
      parentSpanId: context.spanId,
      kind: 'a2a.call',
      startTime: startedAt,
      resource: { 'service.name': 't-agent' },
      attributes: { 'rpc.system': 'a2a', 'rpc.method': 'tasks/send', 'server.address': this.card?.name || this.cardUrl },
    })
    const response = await this.fetchWithTimeout(this.getTaskEndpoint(), {
      method: 'POST',
      headers: injectTraceHeaders(context, { 'Content-Type': 'application/json', ...this.authHeaders }),
      body: JSON.stringify(jsonRpcBody),
    }, 30_000)

    if (!response.ok) {
      scheduleTelemetryExport([{ ...event, status: 'failed', endTime: Date.now(), error: { category: 'a2a_http_error', message: `HTTP ${response.status}` } }])
      throw new Error(`任务发送失败: ${response.status}`)
    }

    const result = await response.json()
    const taskId = result?.result?.id || result?.id || `a2a_${Date.now()}`

    const taskManager = getTaskManager()
    taskManager.updateTaskState(taskId, 'working')
    scheduleTelemetryExport([{ ...event, status: 'completed', endTime: Date.now(), attributes: { ...event.attributes, 't_agent.a2a.task_id': taskId, 't_agent.duration_ms': Date.now() - startedAt } }])

    return { id: taskId, status: 'working' }
  }

  async getTaskStatus(taskId: string): Promise<A2ATaskStatus | null> {
    if (!this.card) return null

    try {
      const response = await this.fetchWithTimeout(this.getTaskEndpoint(taskId), { headers: this.authHeaders })

      if (!response.ok) return null

      const data = await response.json()
      const status: A2ATaskStatus = {
        taskId,
        state: data?.status || data?.state || 'unknown',
        timestamp: new Date().toISOString(),
      }

      if (data?.message) {
        status.message = {
          messageId: data.message.messageId || `msg_${Date.now()}`,
          role: 'agent',
          parts: data.message.parts || [],
        }
      }

      const taskManager = getTaskManager()
      taskManager.updateTaskState(taskId, status.state as A2ATaskState,
        status.message ? {
          messageId: status.message.messageId,
          role: 'agent',
          parts: status.message.parts,
        } : undefined
      )

      return status
    } catch {
      return null
    }
  }

  async* subscribeToTask(taskId: string): AsyncGenerator<A2AEvent> {
    if (!this.card) return

    const taskManager = getTaskManager()

    let state: A2ATaskState = 'working'
    let attempts = 0
    const MAX_ATTEMPTS = 60

    while (attempts < MAX_ATTEMPTS) {
      attempts++

      if (this.card.capabilities.streaming) {
        const connectController = new AbortController()
        const connectTimer = setTimeout(() => connectController.abort(), 10_000)
        try {
          // SSE 连接超时仅用于建立连接，流式持续读取无超时
            const response = await fetch(this.getTaskEndpoint(taskId), {
              headers: { Accept: 'text/event-stream', ...this.authHeaders },
            signal: connectController.signal,
          })
          clearTimeout(connectTimer)

          if (response.ok && response.headers.get('content-type')?.includes('text/event-stream')) {
            const reader = response.body?.getReader()
            if (!reader) throw new Error('No body reader')
            const decoder = new TextDecoder()
            let buffer = ''

            try {
              while (true) {
                const { done, value } = await reader.read()
                if (done) break
                buffer += decoder.decode(value, { stream: true })

                const lines = buffer.split('\n')
                buffer = lines.pop() || ''

                for (const line of lines) {
                  if (line.startsWith('data: ')) {
                    const data = line.slice(6).trim()
                    if (data === '[DONE]') return
                    try {
                      const event = JSON.parse(data) as A2AEvent
                      if (event.state) {
                        state = event.state
                        taskManager.updateTaskState(taskId, state)
                      }
                      if (event.state === 'completed' || event.state === 'failed' || event.state === 'canceled') {
                        yield event
                        return
                      }
                      yield event
                    } catch {
                      yield { type: 'message', taskId, message: { messageId: `msg_${Date.now()}`, role: 'agent', parts: [{ type: 'text', text: data }] } }
                    }
                  }
                }
              }
            } finally {
              reader.releaseLock()
            }
          }
        } catch {
          // SSE 不支持，回退到轮询
        } finally {
          clearTimeout(connectTimer)
        }
      }

      // 轮询模式
      const status = await this.getTaskStatus(taskId)
      if (!status) {
        yield { type: 'error', taskId, error: '无法获取任务状态' }
        return
      }

      state = status.state

      if (status.message) {
        taskManager.updateTaskState(taskId, state, status.message)
        yield { type: 'message', taskId, message: status.message }
      }

      yield { type: 'task_state', taskId, state }

      if (['completed', 'failed', 'canceled', 'rejected'].includes(state)) {
        return
      }

      await new Promise(resolve => setTimeout(resolve, 2000))
    }

    taskManager.updateTaskState(taskId, 'failed')
    yield { type: 'error', taskId, error: `任务超时（${MAX_ATTEMPTS * 2}秒未完成）` }
  }

  async cancelTask(taskId: string): Promise<boolean> {
    if (!this.card) return false

    try {
      const response = await this.fetchWithTimeout(this.getTaskEndpoint(taskId), {
        method: 'DELETE',
        headers: this.authHeaders,
      })

      if (response.ok && (await response.json().catch(() => null))?.success === true) {
        getTaskManager().cancelTask(taskId)
        return true
      }
      return false
    } catch {
      return false
    }
  }
}
