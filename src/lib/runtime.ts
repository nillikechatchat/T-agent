// ====================================================
// Runtime Adapter 抽象层
// 统一接口，支持多种 agent runtime 后端：
// 1. built-in：内置 LLM 运行时（chatCompletion 通用 OpenAI 兼容）
// 2. hermes：Hermes Agent CLI 运行时（技能/记忆/工具）
// 3. openclaw：OpenClaw CLI 运行时（TaskFlows/多模型）
// 4. kimi-code：月之暗面 Kimi Code CLI
// 5. minimax-code：MiniMax MMX-CLI
// 6. mimo-code：小米 MiMo Code
// 7. atom-code：AtomCode CLI（atomcode.atomgit.com）
//
// 安全设计：
// - 全部使用 execFile（数组参数）而非 exec（shell 拼接），杜绝命令注入
// - 长 prompt 通过临时文件 + --prompt-file 传递（仅 AtomCode 支持）
// - 短 prompt 直接作为 --prompt 的值，OS 自动处理特殊字符
// - 敏感环境变量过滤，仅保留 PATH/HOME/USER 等
// - 临时文件用完即删，目录隔离 t-agent-runtime
// ====================================================

import { execFile } from 'child_process'
import { promisify } from 'util'
import { writeFile, unlink, mkdir, readFile } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { randomUUID } from 'crypto'
import { chatCompletion } from '@/lib/llm'
import { TIMEOUT } from '@/lib/constants'
import { ToolLoopProgressTracker } from '@/lib/tool-loop-progress'

const execFileAsync = promisify(execFile)

// ====================================================
// 通用工具函数
// ====================================================

const TEMP_DIR = join(tmpdir(), 't-agent-runtime')

// 写入临时 prompt 文件（用于支持 --prompt-file 的 CLI）
async function writeTempPromptFile(content: string): Promise<string> {
  await mkdir(TEMP_DIR, { recursive: true })
  const path = join(TEMP_DIR, `prompt-${randomUUID()}.txt`)
  await writeFile(path, content, 'utf8')
  return path
}

// 清理临时文件
async function cleanupTempFile(path: string): Promise<void> {
  await unlink(path).catch(() => {})
}

// 通用 CLI 检测：检查命令是否存在于 PATH
async function detectCLI(command: string): Promise<boolean> {
  // 根据平台选择检测命令，避免不必要的失败尝试
  const detectCmd = process.platform === 'win32' ? 'where' : 'which'
  try {
    await execFileAsync(detectCmd, [command], { timeout: 5000 })
    return true
  } catch {
    return false
  }
}

// 获取 CLI 版本（用于健康检查展示）
async function getCLIVersion(command: string, versionArgs: string[] = ['--version']): Promise<string | null> {
  try {
    const safeEnv = buildSafeEnv()
    const { stdout } = await execFileAsync(command, versionArgs, {
      timeout: 5000,
      env: safeEnv,
      maxBuffer: 64 * 1024,
    })
    return stdout.trim().split('\n')[0].slice(0, 120)
  } catch {
    return null
  }
}

// 构建安全环境变量（过滤敏感 API Key）
function buildSafeEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
  const safeEnv: NodeJS.ProcessEnv = { NODE_ENV: process.env.NODE_ENV }
  for (const key of ['PATH', 'HOME', 'USER', 'SHELL', 'LANG', 'LC_ALL', 'TERM', 'SYSTEMROOT', 'TEMP', 'TMP']) {
    if (process.env[key]) safeEnv[key] = process.env[key]
  }
  if (extra) Object.assign(safeEnv, extra)
  return safeEnv
}

// 构建传递给 CLI 的模型环境变量（OpenAI 兼容标准）
// 大多数 CLI（AtomCode/MiMo/Kimi 等）都识别 OPENAI_API_KEY / OPENAI_BASE_URL / OPENAI_MODEL
function buildModelEnv(modelConfig?: RuntimeOptions['modelConfig']): Record<string, string> {
  if (!modelConfig) return {}
  return {
    OPENAI_API_KEY: modelConfig.apiKey,
    OPENAI_BASE_URL: modelConfig.baseUrl,
    OPENAI_MODEL: modelConfig.model,
    // 通用别名（部分 CLI 用这些变量名）
    API_KEY: modelConfig.apiKey,
    API_BASE: modelConfig.baseUrl,
    MODEL_NAME: modelConfig.model,
    // AtomCode 特定（config.toml 也可读环境变量）
    ATOMCODE_API_KEY: modelConfig.apiKey,
    ATOMCODE_BASE_URL: modelConfig.baseUrl,
    ATOMCODE_MODEL: modelConfig.model,
  }
}

// 回退到系统聊天模式（chatCompletion）
async function fallbackToBuiltin(
  messages: RuntimeMessage[],
  options: RuntimeOptions,
  errorMessage: string,
  start: number
): Promise<RuntimeResult> {
  try {
    const result = await chatCompletion(
      messages.map((m) => ({ role: m.role, content: m.content })),
      { model: options.model, temperature: options.temperature }
    )
    return {
      content: result.content + '\n\n---\n⚠️ CLI 运行时调用失败，已回退到系统聊天模式。\n错误：' + errorMessage.slice(0, 200),
      turns: 1,
      stoppedReason: 'fallback',
      durationMs: Date.now() - start,
      fallbackUsed: true,
      errorMessage,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      totalTokens: result.totalTokens,
    }
  } catch (e) {
    return {
      content: `CLI 运行时调用失败，且回退到系统聊天模式也失败：\n\nCLI 错误：${errorMessage}\n\n系统错误：${(e as Error).message}`,
      turns: 0,
      stoppedReason: 'error',
      durationMs: Date.now() - start,
      fallbackUsed: false,
      errorMessage,
    }
  }
}

// 通用 CLI 执行（execFile + 安全环境 + 数组参数，杜绝注入）
interface CLIExecOptions {
  timeout?: number
  cwd?: string
  env?: Record<string, string>
  maxBuffer?: number
}

async function runCLI(
  command: string,
  args: string[],
  options: CLIExecOptions = {}
): Promise<{ stdout: string; stderr: string }> {
  const { timeout = TIMEOUT.CLI_DEFAULT, cwd, env, maxBuffer = 5 * 1024 * 1024 } = options
  const safeEnv = buildSafeEnv(env)
  const { stdout, stderr } = await execFileAsync(command, args, {
    timeout,
    env: safeEnv,
    maxBuffer,
    cwd,
  })
  return { stdout: stdout.toString(), stderr: stderr.toString() }
}

// 带 prompt 的 CLI 执行：
// - mode='inline': prompt 作为 --prompt 的值（execFile 数组参数安全，OS 处理特殊字符）
// - mode='file': prompt 写入临时文件，用 fileArgName（如 --prompt-file）传递，适合长 prompt
async function runCLIWithPrompt(
  command: string,
  baseArgs: string[],
  prompt: string,
  mode: 'inline' | 'file',
  fileArgName: string,
  options: CLIExecOptions = {}
): Promise<{ stdout: string; stderr: string }> {
  if (mode === 'file') {
    const tmpFile = await writeTempPromptFile(prompt)
    try {
      return await runCLI(command, [...baseArgs, fileArgName, tmpFile], options)
    } finally {
      await cleanupTempFile(tmpFile)
    }
  } else {
    // inline: prompt 作为 --prompt 的值
    return await runCLI(command, [...baseArgs, '--prompt', prompt], options)
  }
}

// 友好的错误格式化
function formatCLIError(command: string, err: unknown, installHint?: string): string {
  const e = err as NodeJS.ErrnoException & { stderr?: string; code?: string | number; signal?: string }
  const lines: string[] = []
  lines.push(`${command} 运行时调用失败`)
  if (e.code === 'ENOENT') {
    lines.push(`未找到命令 "${command}"，请先安装。`)
  } else if (e.signal === 'SIGTERM' || e.message?.includes('TIMEDOUT')) {
    lines.push(`执行超时被终止。`)
  } else if (e.code !== undefined) {
    lines.push(`退出码: ${e.code}`)
  }
  if (e.message) lines.push(`错误: ${e.message}`)
  if (e.stderr) lines.push(`stderr: ${e.stderr.trim().slice(0, 800)}`)
  if (installHint) lines.push(`\n安装：${installHint}`)
  return lines.join('\n')
}

// ====================================================
// 类型定义
// ====================================================

export type RuntimeType = 'built-in' | 'hermes' | 'openclaw' | 'kimi-code' | 'minimax-code' | 'mimo-code' | 'atom-code'

export interface RuntimeInfo {
  id: RuntimeType
  label: string
  description: string
  icon: string
  available: boolean // 是否已安装可用
  version?: string // CLI 版本号
  installHint?: string // 安装提示
  docsUrl?: string // 文档地址
  cliCommand?: string // 实际 CLI 命令名
  cliArgs?: string[] // 示例调用参数
  capabilities: string[]
  lastCheckedAt?: number // 上次健康检查时间戳
  status?: 'stable' | 'development' // 运行时状态：stable=稳定可用，development=开发中
}

export interface RuntimeMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface RuntimeOptions {
  model?: string
  temperature?: number
  maxTurns?: number // agent 循环最大轮次
  systemPrompt?: string
  timeout?: number // 执行超时（毫秒），默认 TIMEOUT.CLI_DEFAULT
  workingDir?: string // 工作目录
  // 运行时特有配置
  hermesProfile?: string // Hermes profile 名称
  openclawAgent?: string // OpenClaw agent 名称
  provider?: string // 模型服务商覆盖
  tools?: string[] // 可用工具列表
  disableTools?: string[] // 禁用的工具列表
  extraArgs?: string[] // 额外 CLI 参数（高级用法）
  // 平台模型配置（CLI 运行时通过环境变量传递给本地 LLM CLI）
  // 不传则 CLI 使用自身配置；传递则覆盖 CLI 的模型配置
  modelConfig?: {
    model: string
    baseUrl: string
    apiKey: string
    provider: string
  }
  // CLI 调用失败时是否回退到系统聊天模式（chatCompletion），默认 true
  fallbackToBuiltin?: boolean
  // Agent ID（供 ReAct 循环中工具执行/记忆/Skills 使用）
  agentId?: string
}

export interface RuntimeResult {
  content: string // 最终回复内容
  thinking?: string // 思考链内容（reasoning_content 累积）
  turns?: number // 执行轮次
  stoppedReason?: string // 停止原因
  toolsUsed?: string[] // 使用的工具
  raw?: unknown // 原始输出（调试用）
  durationMs?: number // 执行耗时
  stderr?: string // stderr 输出（verbose 模式下可能有信息）
  fallbackUsed?: boolean // 是否回退到了系统聊天模式
  errorMessage?: string // 错误信息（即使回退成功也保留原始错误）
  // Token 明细（仅内置/Hermes 运行时通过 chatCompletion 填充，CLI 运行时为 0）
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
}

export interface RuntimeAdapter {
  info: RuntimeInfo
  execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult>
  healthCheck(force?: boolean): Promise<boolean>
  // 调试用：返回该运行时的 CLI 调用示例
  help?(): { command: string; args: string[]; description: string }
}

// ====================================================
// 1. 内置 LLM 运行时
// ====================================================
class BuiltinRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'built-in',
    label: '内置运行时',
    description: '通用 OpenAI 兼容 LLM 运行时，支持任意 OpenAI 兼容模型（GLM/GPT/Claude/DeepSeek 等），需配置 API Key',
    icon: 'Cpu',
    available: true,
    capabilities: ['chat', 'markdown', 'a2ui', 'multi-model', 'openai-compatible'],
    status: 'stable',
  }

  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const start = Date.now()
    try {
      const result = await chatCompletion(
        messages.map((m) => ({ role: m.role, content: m.content })),
        { model: options.model, temperature: options.temperature }
      )
      return {
        content: result.content,
        turns: 1,
        stoppedReason: 'completed',
        durationMs: Date.now() - start,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        totalTokens: result.totalTokens,
      }
    } catch (e) {
      const msg = (e as Error).message
      return {
        content: `模型调用失败：${msg}`,
        turns: 0,
        stoppedReason: 'error',
        durationMs: Date.now() - start,
        errorMessage: msg,
      }
    }
  }

  async healthCheck(): Promise<boolean> {
    this.info.available = true
    this.info.lastCheckedAt = Date.now()
    return true
  }

  help() {
    return {
      command: '(内置)',
      args: ['POST /api/agents/[id]/messages'],
      description: '通过 HTTP API 调用 chatCompletion，无需 CLI',
    }
  }
}

// ====================================================
// 2. Hermes Agent SDK 运行时（进程内调用 chatCompletion + ReAct 循环）
// ====================================================
class HermesRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'hermes',
    label: 'Hermes Agent',
    description: 'NousResearch Hermes Agent 自改进运行时（SDK 内置），进程内调用 LLM 实现 Hermes 风格能力：ReAct 循环/技能学习/记忆/工具调用/自改进/MCP 客户端/多平台消息',
    icon: 'Crown',
    available: true,
    installHint: 'SDK 内置，无需安装',
    docsUrl: 'https://github.com/NousResearch/hermes-agent',
    capabilities: ['chat', 'react-loop', 'skills', 'memory', 'tools', 'self-improving', 'mcp-client', 'multi-platform', 'rails'],
    status: 'stable',
  }

  // 构建 Hermes 风格的系统提示，强调其核心能力
  private buildHermesSystemPrompt(options: RuntimeOptions): string {
    const profilePart = options.hermesProfile
      ? `\n当前激活的 Profile：${options.hermesProfile}（用户自定义的运行配置）\n`
      : ''
    const disabledToolsPart = options.disableTools && options.disableTools.length > 0
      ? `\n禁用的工具：${options.disableTools.join(', ')}\n`
      : ''

    return [
      'You are Hermes, a self-improving AI agent runtime inspired by NousResearch Hermes.',
      'You operate in-process via the platform LLM SDK (chatCompletion), no external CLI is required.',
      '',
      '## 核心能力',
      '- ReAct 循环：通过 Reason→Act→Observe 迭代完成复杂任务',
      '- 技能学习（Skills）：能够根据任务动态学习并复用技能',
      '- 记忆（Memory）：跨会话保留上下文与关键事实',
      '- 工具调用（Tools）：在需要时声明并调用工具完成任务',
      '- 自改进（Self-improving）：根据反馈优化自身行为',
      '- MCP 客户端（MCP Client）：可连接 Model Context Protocol 服务器',
      '- 多平台消息（Multi-platform）：支持多平台消息接入与回复',
      '',
      '## 行为准则',
      '- 优先理解用户意图，再决定是否调用工具',
      '- 工具调用需明确说明用途，避免冗余调用',
      '- 回复保持简洁、结构化，使用 Markdown 提升可读性',
      '- 遇到不确定时主动澄清，而非臆测',
      '- 在执行长任务时，分步骤推进并汇报进度',
      profilePart,
      disabledToolsPart,
    ].filter(Boolean).join('\n')
  }

  // 解析 LLM 输出中的工具调用（TOOL_CALL 格式）
  // 支持嵌套 JSON 和带连字符的工具名
  private parseToolCall(content: string): { toolName: string; args: Record<string, unknown> } | null {
    // 匹配 TOOL_CALL: <工具名>\nARGS: {JSON}
    // 工具名支持字母数字和连字符
    const match = content.match(/TOOL_CALL:\s*([\w-]+)\s*\n\s*ARGS:\s*(\{[\s\S]*\})/)
    if (!match) return null
    try {
      const toolName = match[1].trim()
      // 尝试解析 JSON（从第一个 { 到最后一个 }，处理嵌套）
      const jsonStr = match[2]
      const firstBrace = jsonStr.indexOf('{')
      const lastBrace = jsonStr.lastIndexOf('}')
      if (firstBrace === -1 || lastBrace === -1) return null
      const args = JSON.parse(jsonStr.slice(firstBrace, lastBrace + 1))
      return { toolName, args }
    } catch {
      return null
    }
  }

  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const start = Date.now()
    const toolsUsed: string[] = []
    const agentId = options.agentId || ''
    const maxTurns = Math.max(1, options.maxTurns ?? 12)

    // 并行预加载 Rails / Skills / Tools 上下文
    const [railLoaded, skillsContext, toolsPrompt] = await Promise.all([
      (async () => {
        try {
          const { createDefaultRailManager } = await import('@/lib/rails')
          const mgr = createDefaultRailManager({
            enableSafety: true,
            enableTaskCompletion: true,
            enableTokenLimit: true,
            enableLogging: false,
          })
          const beforeResult = await mgr.runBeforeExecute(messages, options)
          return { mgr, beforeResult }
        } catch (e) {
          console.warn('[HermesRuntime] Rails 初始化失败，继续执行:', (e as Error).message)
          return null
        }
      })(),
      (async () => {
        if (!agentId) return ''
        try {
          const { getAgentSkills, buildSkillsContext } = await import('@/lib/skills')
          const skills = await getAgentSkills(agentId)
          return skills.length > 0 ? buildSkillsContext(skills) : ''
        } catch (e) {
          console.warn('[HermesRuntime] Skills 加载失败:', (e as Error).message)
          return ''
        }
      })(),
      (async () => {
        try {
          const { buildToolsPrompt } = await import('@/lib/tools')
          return buildToolsPrompt(options.tools)
        } catch (e) {
          console.warn('[HermesRuntime] 工具提示构建失败:', (e as Error).message)
          return ''
        }
      })(),
    ])

    const railManager: import('@/lib/rails').RailManager | null = railLoaded?.mgr ?? null
    if (railLoaded) {
      if (!railLoaded.beforeResult.proceed) {
        return {
          content: '⚠️ 请求被安全 Rail 拦截（检测到潜在 prompt 注入或违规内容）',
          turns: 0,
          stoppedReason: 'rail_blocked',
          durationMs: Date.now() - start,
          errorMessage: 'Rail beforeExecute 拦截',
        }
      }
      messages = railLoaded.beforeResult.messages
    }

    // === 2. 构建 Hermes 风格消息 ===
    const hermesSystemPrompt = this.buildHermesSystemPrompt(options)
    const finalMessages: RuntimeMessage[] = []
    const hasUserSystem = messages.some((m) => m.role === 'system')
    if (hasUserSystem) {
      const userSystemIdx = messages.findIndex((m) => m.role === 'system')
      const userSystem = messages[userSystemIdx]
      finalMessages.push(
        { role: 'system', content: `${hermesSystemPrompt}\n\n---\n${userSystem.content}` },
        ...messages.filter((_, i) => i !== userSystemIdx)
      )
    } else {
      finalMessages.push({ role: 'system', content: hermesSystemPrompt }, ...messages)
    }

    if (skillsContext) {
      finalMessages[0] = {
        role: 'system',
        content: finalMessages[0].content + skillsContext,
      }
    }

    if (toolsPrompt) {
      finalMessages[0] = {
        role: 'system',
        content: finalMessages[0].content + toolsPrompt,
      }
    }

    // === 5. ReAct 循环：Reason → Act → Observe ===
    const model = options.modelConfig?.model || options.model
    let totalInputTokens = 0
    let totalOutputTokens = 0
    let totalTokens = 0
    let thinkingAccumulated = '' // 累积多轮 ReAct 的思考链内容
    const conversationHistory = [...finalMessages]

    try {
      const loopProgress = new ToolLoopProgressTracker()
      let turn = 0
      while (turn < maxTurns) {
        turn++
        // Reason: 调用 LLM
        const result = await chatCompletion(
          conversationHistory.map((m) => ({ role: m.role, content: m.content })),
          { model, temperature: options.temperature }
        )
        totalInputTokens += result.inputTokens
        totalOutputTokens += result.outputTokens
        totalTokens += result.totalTokens
        // 累积每轮的思考链内容（reasoning_content）
        if (result.thinking) {
          thinkingAccumulated += result.thinking
        }

        // Act: 检查是否有工具调用
        const toolCall = this.parseToolCall(result.content)

        if (!toolCall) {
          // 无工具调用 → 最终回复
          let finalContent = result.content

          // Rails afterExecute 钩子
          if (railManager) {
            const railResult = await railManager.runAfterExecute(messages, {
              content: finalContent,
              turns: turn,
              inputTokens: totalInputTokens,
              outputTokens: totalOutputTokens,
              totalTokens,
            })
            finalContent = railResult.content
          }

          return {
            content: finalContent,
            thinking: thinkingAccumulated,
            turns: turn,
            stoppedReason: 'completed',
            durationMs: Date.now() - start,
            toolsUsed: toolsUsed.length > 0 ? toolsUsed : undefined,
            inputTokens: totalInputTokens,
            outputTokens: totalOutputTokens,
            totalTokens,
          }
        }

        // 有工具调用 → 执行工具
        toolsUsed.push(toolCall.toolName)
        const { executeTool } = await import('@/lib/tools')
        const toolResult = await executeTool(agentId, toolCall.toolName, toolCall.args)

        // Rails shouldTerminate 检查
        if (railManager) {
          const shouldTerminate = await railManager.runShouldTerminate(
            conversationHistory,
            { content: toolResult.output, turns: turn, totalTokens }
          )
          if (shouldTerminate) {
            return {
              content: `任务循环被 Rail 终止（已完成 ${turn} 轮）。\n\n${toolResult.output}`,
              thinking: thinkingAccumulated,
              turns: turn,
              stoppedReason: 'rail_terminated',
              durationMs: Date.now() - start,
              toolsUsed: toolsUsed.length > 0 ? toolsUsed : undefined,
              inputTokens: totalInputTokens,
              outputTokens: totalOutputTokens,
              totalTokens,
            }
          }
        }

        // Observe: 将工具结果加入对话历史
        conversationHistory.push(
          { role: 'assistant', content: result.content },
          { role: 'user', content: `[工具执行结果] ${toolCall.toolName}:\n${toolResult.success ? toolResult.output : `错误：${toolResult.error}`}` }
        )
        const loopStopReason = loopProgress.record([{
          tool: toolCall.toolName,
          args: toolCall.args,
          success: toolResult.success,
          output: toolResult.output,
          error: toolResult.error,
        }])
        if (loopStopReason) {
          return {
            content: `工具循环已停止：${loopStopReason}`,
            thinking: thinkingAccumulated,
            turns: turn,
            stoppedReason: 'repeated_tool_loop',
            durationMs: Date.now() - start,
            toolsUsed: toolsUsed.length > 0 ? toolsUsed : undefined,
            inputTokens: totalInputTokens,
            outputTokens: totalOutputTokens,
            totalTokens,
          }
        }
      }

      return {
        content: `已达到最大执行轮次 (${maxTurns})，任务提前收敛返回。`,
        thinking: thinkingAccumulated,
        turns: turn,
        stoppedReason: 'max_turns',
        durationMs: Date.now() - start,
        toolsUsed: toolsUsed.length > 0 ? toolsUsed : undefined,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        totalTokens,
      }
    } catch (e) {
      const errMsg = `Hermes SDK 调用失败：${(e as Error).message}`
      if (options.fallbackToBuiltin !== false) {
        return await fallbackToBuiltin(messages, options, errMsg, start)
      }
      return {
        content: errMsg,
        thinking: thinkingAccumulated,
        turns: 0,
        stoppedReason: 'error',
        durationMs: Date.now() - start,
        errorMessage: errMsg,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        totalTokens,
      }
    }
  }

  // SDK 方式无需检测 CLI 是否安装，始终返回 true
  async healthCheck(): Promise<boolean> {
    this.info.available = true
    this.info.lastCheckedAt = Date.now()
    return true
  }

  help() {
    return {
      command: '(SDK 内置 + ReAct)',
      args: ['chatCompletion(messages, { model, temperature }) + ReAct loop'],
      description: 'Hermes Agent SDK 运行时，进程内调用 LLM + ReAct 循环 + Rails + Skills + 工具',
    }
  }
}

// ====================================================
// 3. OpenClaw CLI 运行时
// ====================================================
class OpenClawRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'openclaw',
    label: 'OpenClaw',
    description: 'OpenClaw AI agent runtime，支持多模型(GPT-4o/Claude/Gemini/DeepSeek)、持久记忆、TaskFlows 工作流',
    icon: 'Network',
    available: false,
    installHint: 'npm install -g openclaw 或参考 https://docs.openclaw.ai',
    docsUrl: 'https://docs.openclaw.ai',
    cliCommand: 'openclaw',
    capabilities: ['chat', 'memory', 'tools', 'taskflows', 'multi-model', 'plugins', 'channels'],
    status: 'development',
  }

  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const start = Date.now()
    // 开发中运行时：CLI 未安装时直接返回提示，不尝试调用 CLI
    if (!this.info.available && this.info.status === 'development') {
      return {
        content: '该运行时正在开发中，暂不可用。请使用内置运行时或 Hermes 运行时。',
        turns: 0,
        stoppedReason: 'runtime_in_development',
        errorMessage: '运行时开发中',
        durationMs: Date.now() - start,
      }
    }
    const prompt = buildPrompt(messages)
    const modelEnv = buildModelEnv(options.modelConfig)
    const args: string[] = ['--no-tui']
    if (options.maxTurns) args.push('--max-turns', String(options.maxTurns))
    if (options.openclawAgent) args.push('--agent', options.openclawAgent)
    const modelId = options.modelConfig?.model || options.model
    if (modelId) args.push('--model', modelId)
    if (options.extraArgs) args.push(...options.extraArgs)

    try {
      const { stdout, stderr } = await runCLIWithPrompt(
        'openclaw',
        args,
        prompt,
        'inline',
        '--prompt-file',
        { timeout: options.timeout ?? TIMEOUT.CLI_OPENCLAW, cwd: options.workingDir, env: modelEnv }
      )
      return {
        content: stdout.trim(),
        turns: 1,
        stoppedReason: 'completed',
        durationMs: Date.now() - start,
        stderr: stderr.trim() || undefined,
      }
    } catch (e) {
      const errMsg = formatCLIError('openclaw', e, this.info.installHint)
      if (options.fallbackToBuiltin !== false) {
        return await fallbackToBuiltin(messages, options, errMsg, start)
      }
      return {
        content: errMsg,
        turns: 0,
        stoppedReason: 'error',
        durationMs: Date.now() - start,
        errorMessage: errMsg,
      }
    }
  }

  async healthCheck(force = false): Promise<boolean> {
    if (!force && this.info.lastCheckedAt && Date.now() - this.info.lastCheckedAt < 30000) {
      return this.info.available
    }
    const available = await detectCLI('openclaw')
    this.info.available = available
    this.info.lastCheckedAt = Date.now()
    if (available) {
      this.info.version = await getCLIVersion('openclaw') ?? undefined
    }
    return available
  }

  help() {
    return {
      command: 'openclaw',
      args: ['--no-tui', '--max-turns', '8', '--prompt', '"你的任务"'],
      description: 'OpenClaw CLI，多模型 + TaskFlows',
    }
  }
}

// ====================================================
// 4. Kimi Code CLI 运行时（月之暗面）
// ====================================================
class KimiCodeRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'kimi-code', label: 'Kimi Code',
    description: '月之暗面 Kimi Code CLI，终端 AI Agent，支持代码理解/修改/Shell 执行/搜索',
    icon: 'Search', available: false,
    installHint: '参考 https://moonshotai.github.io/kimi-code/ 安装 Kimi Code',
    docsUrl: 'https://moonshotai.github.io/kimi-code/',
    cliCommand: 'kimi',
    capabilities: ['chat', 'coding', 'shell', 'search', 'agent', 'multi-model'],
    status: 'development',
  }
  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const start = Date.now()
    // 开发中运行时：CLI 未安装时直接返回提示，不尝试调用 CLI
    if (!this.info.available && this.info.status === 'development') {
      return {
        content: '该运行时正在开发中，暂不可用。请使用内置运行时或 Hermes 运行时。',
        turns: 0,
        stoppedReason: 'runtime_in_development',
        errorMessage: '运行时开发中',
        durationMs: Date.now() - start,
      }
    }
    const prompt = buildPrompt(messages)
    const modelEnv = buildModelEnv(options.modelConfig)
    const args: string[] = []
    const modelId = options.modelConfig?.model || options.model
    if (modelId) args.push('--model', modelId)
    if (options.maxTurns) args.push('--max-turns', String(options.maxTurns))
    if (options.extraArgs) args.push(...options.extraArgs)
    try {
      const { stdout, stderr } = await runCLIWithPrompt(
        'kimi', args, prompt, 'inline', '--prompt-file',
        { timeout: options.timeout ?? TIMEOUT.CLI_OPENCLAW, cwd: options.workingDir, env: modelEnv }
      )
      return { content: stdout.trim(), turns: 1, stoppedReason: 'completed', durationMs: Date.now() - start, stderr: stderr.trim() || undefined }
    } catch (e) {
      const errMsg = formatCLIError('kimi', e, this.info.installHint)
      if (options.fallbackToBuiltin !== false) {
        return await fallbackToBuiltin(messages, options, errMsg, start)
      }
      return { content: errMsg, turns: 0, stoppedReason: 'error', durationMs: Date.now() - start, errorMessage: errMsg }
    }
  }
  async healthCheck(force = false): Promise<boolean> {
    if (!force && this.info.lastCheckedAt && Date.now() - this.info.lastCheckedAt < 30000) return this.info.available
    const available = await detectCLI('kimi')
    this.info.available = available
    this.info.lastCheckedAt = Date.now()
    if (available) this.info.version = await getCLIVersion('kimi') ?? undefined
    return available
  }
  help() {
    return { command: 'kimi', args: ['--prompt', '"你的任务"'], description: 'Kimi Code CLI（月之暗面）' }
  }
}

// ====================================================
// 5. MiniMax Code CLI 运行时（MiniMax MMX-CLI）
// ====================================================
class MiniMaxCodeRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'minimax-code', label: 'MiniMax Code',
    description: 'MiniMax MMX-CLI 命令行 Agent 工具，支持视频生成/语音合成/音乐创作/编程',
    icon: 'Sparkles', available: false,
    installHint: 'npm install -g mmx-cli 或参考 https://platform.minimaxi.com/docs/token-plan/minimax-cli',
    docsUrl: 'https://platform.minimaxi.com/docs/token-plan/minimax-cli',
    cliCommand: 'mmx',
    capabilities: ['chat', 'coding', 'multimodal', 'video', 'audio', 'music', 'agent-team'],
    status: 'development',
  }
  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const start = Date.now()
    // 开发中运行时：CLI 未安装时直接返回提示，不尝试调用 CLI
    if (!this.info.available && this.info.status === 'development') {
      return {
        content: '该运行时正在开发中，暂不可用。请使用内置运行时或 Hermes 运行时。',
        turns: 0,
        stoppedReason: 'runtime_in_development',
        errorMessage: '运行时开发中',
        durationMs: Date.now() - start,
      }
    }
    const prompt = buildPrompt(messages)
    const modelEnv = buildModelEnv(options.modelConfig)
    const args: string[] = []
    const modelId = options.modelConfig?.model || options.model
    if (modelId) args.push('--model', modelId)
    if (options.maxTurns) args.push('--max-turns', String(options.maxTurns))
    if (options.extraArgs) args.push(...options.extraArgs)
    try {
      const { stdout, stderr } = await runCLIWithPrompt(
        'mmx', args, prompt, 'inline', '--prompt-file',
        { timeout: options.timeout ?? TIMEOUT.CLI_OPENCLAW, cwd: options.workingDir, env: modelEnv }
      )
      return { content: stdout.trim(), turns: 1, stoppedReason: 'completed', durationMs: Date.now() - start, stderr: stderr.trim() || undefined }
    } catch (e) {
      const errMsg = formatCLIError('mmx', e, this.info.installHint)
      if (options.fallbackToBuiltin !== false) {
        return await fallbackToBuiltin(messages, options, errMsg, start)
      }
      return { content: errMsg, turns: 0, stoppedReason: 'error', durationMs: Date.now() - start, errorMessage: errMsg }
    }
  }
  async healthCheck(force = false): Promise<boolean> {
    if (!force && this.info.lastCheckedAt && Date.now() - this.info.lastCheckedAt < 30000) return this.info.available
    const available = await detectCLI('mmx')
    this.info.available = available
    this.info.lastCheckedAt = Date.now()
    if (available) this.info.version = await getCLIVersion('mmx') ?? undefined
    return available
  }
  help() {
    return { command: 'mmx', args: ['--prompt', '"你的任务"'], description: 'MiniMax MMX-CLI' }
  }
}

// ====================================================
// 6. MiMo Code CLI 运行时（小米 MiMo Code）
// ====================================================
class MiMoCodeRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'mimo-code', label: 'MiMo Code',
    description: '小米 MiMo Code 终端编程 Agent，MIT 开源，持久记忆/无限上下文/Agent 协同优化',
    icon: 'Cpu', available: false,
    installHint: '参考 https://mimo.xiaomi.com/mimocode/start 安装 MiMo Code',
    docsUrl: 'https://mimo.xiaomi.com/mimocode/start',
    cliCommand: 'mimo',
    capabilities: ['chat', 'coding', 'memory', 'infinite-context', 'agent-collaboration', 'compose-mode', 'multi-model'],
    status: 'development',
  }
  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const start = Date.now()
    // 开发中运行时：CLI 未安装时直接返回提示，不尝试调用 CLI
    if (!this.info.available && this.info.status === 'development') {
      return {
        content: '该运行时正在开发中，暂不可用。请使用内置运行时或 Hermes 运行时。',
        turns: 0,
        stoppedReason: 'runtime_in_development',
        errorMessage: '运行时开发中',
        durationMs: Date.now() - start,
      }
    }
    const prompt = buildPrompt(messages)
    const modelEnv = buildModelEnv(options.modelConfig)
    const args: string[] = []
    const modelId = options.modelConfig?.model || options.model
    if (modelId) args.push('--model', modelId)
    if (options.maxTurns) args.push('--max-turns', String(options.maxTurns))
    if (options.extraArgs) args.push(...options.extraArgs)
    try {
      const { stdout, stderr } = await runCLIWithPrompt(
        'mimo', args, prompt, 'inline', '--prompt-file',
        { timeout: options.timeout ?? TIMEOUT.CLI_OPENCLAW, cwd: options.workingDir, env: modelEnv }
      )
      return { content: stdout.trim(), turns: 1, stoppedReason: 'completed', durationMs: Date.now() - start, stderr: stderr.trim() || undefined }
    } catch (e) {
      const errMsg = formatCLIError('mimo', e, this.info.installHint)
      if (options.fallbackToBuiltin !== false) {
        return await fallbackToBuiltin(messages, options, errMsg, start)
      }
      return { content: errMsg, turns: 0, stoppedReason: 'error', durationMs: Date.now() - start, errorMessage: errMsg }
    }
  }
  async healthCheck(force = false): Promise<boolean> {
    if (!force && this.info.lastCheckedAt && Date.now() - this.info.lastCheckedAt < 30000) return this.info.available
    const available = await detectCLI('mimo')
    this.info.available = available
    this.info.lastCheckedAt = Date.now()
    if (available) this.info.version = await getCLIVersion('mimo') ?? undefined
    return available
  }
  help() {
    return { command: 'mimo', args: ['--prompt', '"你的任务"'], description: 'MiMo Code CLI（小米）' }
  }
}

// ====================================================
// 7. AtomCode CLI 运行时（开源终端 AI 编码 Agent）
// 参考: https://atomcode.atomgit.com/docs/basic-usage.html
// CLI 参数:
//   --prompt TEXT / -p        Headless 模式，单次执行，回复写到 stdout
//   --prompt-file PATH        从文件读取 prompt（与 -p 互斥，适合长文本）
//   --max-turns N             Agent 循环最大轮数
//   --provider NAME           覆盖默认 provider
//   --model NAME              覆盖当前 provider 的 model
//   --config PATH             使用指定的配置文件
//   --dir PATH / -C           工作目录
//   --verbose / -v            工具调用信息打到 stderr
//   --disable-tools LIST      逗号分隔，禁用某些工具
// ====================================================
class AtomCodeRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'atom-code', label: 'AtomCode',
    description: '开源终端 AI 编码 Agent（Rust），Claude Code 替代品，支持任意 OpenAI 兼容 LLM，21 个内置工具',
    icon: 'Code2', available: false,
    installHint: 'curl -fsSL https://atomcode.atomgit.com/install.sh | bash',
    docsUrl: 'https://atomcode.atomgit.com/docs/index.html',
    cliCommand: 'atomcode',
    cliArgs: ['--prompt-file', '/tmp/prompt.txt', '--max-turns', '8', '--verbose'],
    capabilities: ['chat', 'coding', 'self-verify', 'multi-model', 'openai-compatible', 'autonomous', 'mcp', 'skills', 'plugins'],
    status: 'development',
  }

  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const start = Date.now()
    // 开发中运行时：CLI 未安装时直接返回提示，不尝试调用 CLI
    if (!this.info.available && this.info.status === 'development') {
      return {
        content: '该运行时正在开发中，暂不可用。请使用内置运行时或 Hermes 运行时。',
        turns: 0,
        stoppedReason: 'runtime_in_development',
        errorMessage: '运行时开发中',
        durationMs: Date.now() - start,
      }
    }
    const prompt = buildPrompt(messages)
    const modelEnv = buildModelEnv(options.modelConfig)
    // AtomCode 官方推荐 --prompt-file 传递长 prompt（与 -p 互斥）
    const args: string[] = ['--verbose'] // 工具调用打到 stderr，stdout 保持纯净回复
    if (options.maxTurns) args.push('--max-turns', String(options.maxTurns))
    // 优先使用平台配置的 model + provider
    const modelId = options.modelConfig?.model || options.model
    if (modelId) args.push('--model', modelId)
    // AtomCode --provider 指定 OpenAI 兼容 provider，配合环境变量使用
    const providerName = options.provider || (options.modelConfig ? 'openai-compatible' : undefined)
    if (providerName) args.push('--provider', providerName)
    if (options.workingDir) args.push('--dir', options.workingDir)
    if (options.disableTools && options.disableTools.length > 0) {
      args.push('--disable-tools', options.disableTools.join(','))
    }
    if (options.extraArgs) args.push(...options.extraArgs)

    try {
      const { stdout, stderr } = await runCLIWithPrompt(
        'atomcode',
        args,
        prompt,
        'file', // 使用 --prompt-file 临时文件，支持长 prompt
        '--prompt-file',
        { timeout: options.timeout ?? TIMEOUT.CLI_ATOMCODE, cwd: options.workingDir, env: modelEnv } // AtomCode agent 循环较长，给 5 分钟
      )
      return {
        content: stdout.trim(),
        turns: 1,
        stoppedReason: 'completed',
        durationMs: Date.now() - start,
        stderr: stderr.trim() || undefined,
        toolsUsed: extractToolsFromStderr(stderr),
      }
    } catch (e) {
      const errMsg = formatCLIError('atomcode', e, this.info.installHint)
      // 失败回退到系统聊天模式
      if (options.fallbackToBuiltin !== false) {
        return await fallbackToBuiltin(messages, options, errMsg, start)
      }
      return {
        content: errMsg,
        turns: 0,
        stoppedReason: 'error',
        durationMs: Date.now() - start,
        errorMessage: errMsg,
      }
    }
  }

  async healthCheck(force = false): Promise<boolean> {
    if (!force && this.info.lastCheckedAt && Date.now() - this.info.lastCheckedAt < 30000) {
      return this.info.available
    }
    const available = await detectCLI('atomcode')
    this.info.available = available
    this.info.lastCheckedAt = Date.now()
    if (available) {
      this.info.version = await getCLIVersion('atomcode', ['--version']) ?? undefined
    }
    return available
  }

  help() {
    return {
      command: 'atomcode',
      args: ['--prompt-file', '/tmp/prompt.txt', '--max-turns', '8', '--verbose'],
      description: 'AtomCode CLI（atomcode.atomgit.com），--prompt-file 支持长 prompt',
    }
  }
}

// 从 AtomCode verbose stderr 中提取使用的工具名
function extractToolsFromStderr(stderr: string): string[] {
  const tools = new Set<string>()
  // 匹配类似 "tool_call: read_file" / "calling tool: bash" 等模式
  const patterns = [
    /tool_call[:\s]+([a-z_]+)/gi,
    /calling tool[:\s]+([a-z_]+)/gi,
    /\[tool:([a-z_]+)\]/gi,
  ]
  for (const p of patterns) {
    let m: RegExpExecArray | null
    while ((m = p.exec(stderr)) !== null) {
      tools.add(m[1].toLowerCase())
    }
  }
  return Array.from(tools)
}

// 辅助：从消息数组构建 prompt
function buildPrompt(messages: RuntimeMessage[]): string {
  const parts: string[] = []
  for (const m of messages) {
    const label = m.role === 'system' ? 'System' : m.role === 'user' ? 'User' : 'Assistant'
    parts.push(`[${label}]\n${m.content}`)
  }
  return parts.join('\n\n')
}

// ====================================================
// 运行时注册表
// ====================================================
const globalForRuntimes = globalThis as unknown as {
  __tagentRuntimes?: Map<RuntimeType, RuntimeAdapter>
}
const runtimes: Map<RuntimeType, RuntimeAdapter> = globalForRuntimes.__tagentRuntimes ?? new Map()
if (process.env.NODE_ENV !== 'production') {
  globalForRuntimes.__tagentRuntimes = runtimes
}

export function registerRuntime(adapter: RuntimeAdapter) {
  runtimes.set(adapter.info.id, adapter)
}

export function getRuntime(type: RuntimeType): RuntimeAdapter | undefined {
  return runtimes.get(type)
}

export function listRuntimes(): RuntimeInfo[] {
  return Array.from(runtimes.values()).map((r) => r.info)
}

export async function checkAllRuntimes(force = false): Promise<RuntimeInfo[]> {
  const adapters = Array.from(runtimes.values())
  await Promise.all(adapters.map((a) => a.healthCheck(force).catch(() => false)))
  return adapters.map((a) => a.info)
}

// 统一执行入口：根据 runtime 类型路由
export async function executeWithRuntime(
  runtime: RuntimeType,
  messages: RuntimeMessage[],
  options: RuntimeOptions
): Promise<RuntimeResult> {
  const adapter = runtimes.get(runtime)
  if (!adapter) {
    return {
      content: `运行时「${runtime}」未注册`,
      turns: 0,
      stoppedReason: 'runtime_not_found',
    }
  }
  return adapter.execute(messages, options)
}

// 调试用：测试某个运行时是否可用（执行一个最简单的 ping）
export async function testRuntime(type: RuntimeType): Promise<{ ok: boolean; content: string; durationMs: number; stderr?: string }> {
  const adapter = runtimes.get(type)
  if (!adapter) {
    return { ok: false, content: `运行时「${type}」未注册`, durationMs: 0 }
  }
  const start = Date.now()
  try {
    const result = await adapter.execute(
      [{ role: 'user', content: '请回复"pong"两个字，不要多说。' }],
      { maxTurns: 2, timeout: 60000 }
    )
    return {
      ok: result.stoppedReason !== 'error',
      content: result.content,
      durationMs: Date.now() - start,
      stderr: result.stderr,
    }
  } catch (e) {
    return {
      ok: false,
      content: formatCLIError(adapter.info.cliCommand || type, e, adapter.info.installHint),
      durationMs: Date.now() - start,
    }
  }
}

// 获取运行时的帮助信息（CLI 调用示例）
export function getRuntimeHelp(type: RuntimeType): { command: string; args: string[]; description: string } | null {
  const adapter = runtimes.get(type)
  if (!adapter?.help) return null
  return adapter.help()
}

// 注册默认运行时
registerRuntime(new BuiltinRuntime())
registerRuntime(new HermesRuntime())
registerRuntime(new OpenClawRuntime())
registerRuntime(new KimiCodeRuntime())
registerRuntime(new MiniMaxCodeRuntime())
registerRuntime(new MiMoCodeRuntime())
registerRuntime(new AtomCodeRuntime())
