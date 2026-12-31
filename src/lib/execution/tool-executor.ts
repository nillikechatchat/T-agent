// ====================================================
// Governed Tool Executor：治理型工具执行网关
// 统一内置工具与 MCP v2 流式工具的：
// 1. MoonBit 物理约束前置拦截（越权/暴力重试/死循环）
// 2. HITL 风险分级审批与断点快照生成
// 3. 协作模式确认与 OTEL 全链路 Span 追踪
// ====================================================

import { executeTool, getToolsForAgent } from '@/lib/tools'
import { getHITLManager, ApprovalLevel } from '@/lib/hitl-manager'
import { getCollabMode, shouldConfirm } from '@/lib/collab-mode'
import type { ChatAuthorizationMode } from '@/lib/chat-execution-policy'
import { createNamedLogger } from '@/lib/logger'
import { getTraceManager, type OtelHerTrace } from '@/lib/otel-exporter'
import type { ConstraintEngine } from '@/lib/constraint'
import type { ChatMessage, StreamChunk } from '@/lib/llm'
import { analyzeToolCallWithMoonBit, type MoonBitToolCallRisk } from '@/lib/constraint/moonbit-runtime'

const logger = createNamedLogger('tool-executor')

const PARALLEL_READ_ONLY_TOOLS = new Set([
  'read_file',
  'list_files',
  'memory_search',
  'web_fetch',
  'list_a2a_peers',
])

export interface PendingToolCallItem {
  id: string
  name: string
  args: Record<string, unknown>
}

export interface ExecutedToolResultItem {
  callId: string
  name: string
  args: Record<string, unknown>
  result: { success: boolean; output: string; error?: string }
  durationMs: number
}

export interface ToolConstraintCheckOutcome {
  blocked: boolean
  reason?: string
  risk?: MoonBitToolCallRisk
}

export async function checkToolCallConstraint(
  constraintEngine: ConstraintEngine,
  agentId: string | undefined,
  toolName: string | undefined,
  args: unknown,
  result?: unknown
): Promise<ToolConstraintCheckOutcome> {
  let advisoryRisk: MoonBitToolCallRisk | undefined
  try {
    const toolArgs =
      args && typeof args === 'object' ? (args as Record<string, unknown>) : undefined
    const constraintResult = await constraintEngine.run(
      () => ({ tool: toolName, args, result }),
      {
        action: 'tool_call',
        toolName: toolName || '',
        args: toolArgs,
      }
    )
    if (constraintResult.blocked) {
      const criticalMessage = constraintResult.detections.find(
        (d) => d.severity === 'critical'
      )?.message
      return {
        blocked: true,
        reason:
          criticalMessage ??
          constraintResult.blockReason ??
          '命中 critical 级别行为检测',
      }
    }
    if (constraintResult.detections.length > 0) {
      logger.warn('工具调用触发约束检测（非拦截）', {
        agentId,
        tool: toolName,
        riskScore: constraintResult.riskScore,
        detections: constraintResult.detections.map((d) => `${d.severity}:${d.message}`),
      })
    }
  } catch (error) {
    logger.warn('约束引擎调用失败（tool_call）', {
      agentId,
      error: (error as Error).message,
    })
  }

  try {
    advisoryRisk = analyzeToolCallWithMoonBit(toolName || 'unknown', args)
    if (advisoryRisk.score > 0) {
      logger.warn('MoonBit 工具风险建议（未改变执行决策）', {
        agentId,
        tool: toolName,
        riskLevel: advisoryRisk.level,
        riskScore: advisoryRisk.score,
        reasons: advisoryRisk.reasons,
        approval: advisoryRisk.approval,
      })
    }
  } catch (error) {
    logger.warn('MoonBit 工具风险分析失败（tool_call）', {
      agentId,
      error: (error as Error).message,
    })
  }
  return { blocked: false, risk: advisoryRisk }
}

export interface ExecuteToolBatchOptions {
  agentId?: string
  conversationId?: string
  toolTurn: number
  pendingToolCalls: PendingToolCallItem[]
  chatMessages: ChatMessage[]
  fullReply: string
  fullThinking: string
  trace?: OtelHerTrace
  authorizationMode?: ChatAuthorizationMode
}

export interface ToolBatchSummary {
  toolResults: ExecutedToolResultItem[]
  blockedCallIds: Set<string>
}

export async function* executeGovernedToolBatch(
  options: ExecuteToolBatchOptions
): AsyncGenerator<StreamChunk, ToolBatchSummary, void> {
  const {
    agentId,
    conversationId,
    toolTurn,
    pendingToolCalls,
    chatMessages,
    fullReply,
    fullThinking,
    trace,
    authorizationMode: requestedAuthorizationMode,
  } = options
  const tracer = getTraceManager()
  const agentTools = await getToolsForAgent(agentId || '')
  const blockedCallIds = new Set<string>()
  const toolResults: ExecutedToolResultItem[] = []

  // 1. 先串行执行 HITL 风险分级审批检查，确定可执行工具集合
  const hitlManager = getHITLManager()
  const authorizationMode: ChatAuthorizationMode =
    requestedAuthorizationMode ??
    (agentId
      ? await getCollabMode(agentId).catch((): ChatAuthorizationMode => 'on_exception')
      : 'on_exception')
  const allowAllForSession = hitlManager.isAllowAllForSession(conversationId)
  if (authorizationMode === 'full_access') {
    logger.info('授权策略：全部放权，跳过交互式审批', {
      agentId,
      conversationId,
      toolCount: pendingToolCalls.length,
      tools: pendingToolCalls.map((tc) => tc.name),
    })
  }
  const approvedCalls: PendingToolCallItem[] = []
  for (const tc of pendingToolCalls) {
    if (authorizationMode === 'full_access' || allowAllForSession) {
      approvedCalls.push(tc)
      continue
    }

    let hitlLevel = await hitlManager.shouldPause(
      tc.name,
      tc.args,
      agentId || '',
      conversationId
    )
    if (!hitlLevel && conversationId) {
      try {
        if (
          await shouldConfirm(
            agentId || '',
            {
              toolName: tc.name,
              args: tc.args,
              agentId: agentId || '',
            },
            authorizationMode
          )
        ) {
          hitlLevel = ApprovalLevel.HIGH
        }
      } catch {
        // 协作配置不可用时沿用默认 HITL 策略，不额外阻塞工具
      }
    }
    if (
      hitlLevel &&
      hitlLevel !== ApprovalLevel.LOW
    ) {
      const snapshot = await hitlManager.createSnapshot({
        agentId: agentId || '',
        conversationId: conversationId || '',
        pendingToolCall: { name: tc.name, args: tc.args, callId: tc.id },
        approvalLevel: hitlLevel,
        chatMessages,
        fullReply,
        fullThinking,
        toolTurn,
      })
      yield {
        type: 'hitl_approval_required',
        tool: tc.name,
        args: tc.args,
        callId: tc.id,
        result: {
          success: false,
          output: '',
          error: `工具调用需要审批（级别: ${hitlLevel}），审批 ID: ${snapshot.id}`,
          hitlSnapshotId: snapshot.id,
          hitlLevel,
        },
      }
      blockedCallIds.add(tc.id)
      logger.warn('HITL 审批暂停', {
        agentId,
        conversationId,
        tool: tc.name,
        level: hitlLevel,
        snapshotId: snapshot.id,
      })
      continue
    }

    approvedCalls.push(tc)
  }

  const executeBuiltinCall = async (
    tc: PendingToolCallItem
  ): Promise<ExecutedToolResultItem> => {
    const toolStartedAt = Date.now()
    try {
      const result = await executeTool(agentId || '', tc.name, tc.args)
      const durationMs = Date.now() - toolStartedAt
      if (trace) {
        tracer
          .traceToolCall(trace, tc.name, tc.args, result.output || '', durationMs)
          .catch(() => {})
      }
      return {
        callId: tc.id,
        name: tc.name,
        args: tc.args,
        result,
        durationMs,
      }
    } catch (error) {
      const durationMs = Date.now() - toolStartedAt
      if (trace) {
        tracer
          .traceToolCall(trace, tc.name, tc.args, '', durationMs, error as Error)
          .catch(() => {})
      }
      return {
        callId: tc.id,
        name: tc.name,
        args: tc.args,
        result: { success: false, output: '', error: (error as Error).message },
        durationMs,
      }
    }
  }

  // 2. 分段执行：连续只读内置工具并行扇出，写操作/MCP 流式工具作为顺序屏障
  let index = 0
  while (index < approvedCalls.length) {
    const tc = approvedCalls[index]
    const agentTool = agentTools.find((t) => t.definition.name === tc.name)
    const isMcp = agentTool?._meta && agentTool._meta.source === 'mcp'
    const mcpMeta = isMcp
      ? (agentTool!._meta as {
          source: 'mcp'
          serverId: string
          serverName: string
          transport: string
          streamEnabled: boolean
        })
      : null

    if (!isMcp && PARALLEL_READ_ONLY_TOOLS.has(tc.name)) {
      const readBatch: PendingToolCallItem[] = [tc]
      let cursor = index + 1
      while (cursor < approvedCalls.length) {
        const nextTc = approvedCalls[cursor]
        const nextAgentTool = agentTools.find((t) => t.definition.name === nextTc.name)
        const nextIsMcp = nextAgentTool?._meta && nextAgentTool._meta.source === 'mcp'
        if (!nextIsMcp && PARALLEL_READ_ONLY_TOOLS.has(nextTc.name)) {
          readBatch.push(nextTc)
          cursor++
        } else {
          break
        }
      }
      const batchResults = await Promise.all(readBatch.map(executeBuiltinCall))
      toolResults.push(...batchResults)
      index = cursor
      continue
    }

    // 2. 执行工具（MCP 流式 vs 内置工具）
    if (isMcp && mcpMeta && mcpMeta.streamEnabled) {
      const toolStartedAt = Date.now()
      try {
        const { executeMcpToolStream } = await import('@/lib/mcp-v2/tool-adapter')
        let fullOutput = ''
        for await (const chunk of executeMcpToolStream(
          agentId || '',
          tc.name,
          tc.args,
          mcpMeta.serverId,
          mcpMeta.serverName,
          mcpMeta.transport as 'stdio' | 'streamable-http' | 'sse'
        )) {
          fullOutput += chunk.content
          yield {
            type: 'tool_progress',
            tool: tc.name,
            callId: tc.id,
            content: chunk.content,
          }
        }
        const durationMs = Date.now() - toolStartedAt
        toolResults.push({
          callId: tc.id,
          name: tc.name,
          args: tc.args,
          result: { success: true, output: fullOutput },
          durationMs,
        })
        if (trace) {
          tracer
            .traceToolCall(trace, tc.name, tc.args, fullOutput.slice(0, 500) || '', durationMs)
            .catch(() => {})
        }
      } catch (error) {
        const durationMs = Date.now() - toolStartedAt
        if (trace) {
          tracer
            .traceToolCall(trace, tc.name, tc.args, '', durationMs, error as Error)
            .catch(() => {})
        }
        toolResults.push({
          callId: tc.id,
          name: tc.name,
          args: tc.args,
          result: { success: false, output: '', error: (error as Error).message },
          durationMs,
        })
      }
    } else {
      toolResults.push(await executeBuiltinCall(tc))
    }
    index++
  }

  return { toolResults, blockedCallIds }
}
