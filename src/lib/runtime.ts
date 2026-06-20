// ====================================================
// Runtime Adapter 抽象层
// 统一接口，支持多种 agent runtime 后端：
// 1. built-in：内置 LLM 运行时（现有 chatCompletion）
// 2. hermes：Hermes Agent CLI 运行时（技能/记忆/工具）
// 3. openclaw：OpenClaw CLI 运行时（TaskFlows/多模型）
// 4. mcp：MCP 协议运行时（未来扩展）
//
// 每个 runtime 拥有一个 prepared model loop：
// 接收 prompt → 驱动模型输出 → 处理工具调用 → 返回完成的 turn
// ====================================================

import { exec } from 'child_process'
import { promisify } from 'util'
import { chatCompletion } from '@/lib/llm'

const execAsync = promisify(exec)

export type RuntimeType = 'built-in' | 'hermes' | 'openclaw' | 'mcp'

export interface RuntimeInfo {
  id: RuntimeType
  label: string
  description: string
  icon: string
  available: boolean // 是否已安装可用
  installHint?: string // 安装提示
  capabilities: string[]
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
  // 运行时特有配置
  hermesProfile?: string // Hermes profile 名称
  openclawAgent?: string // OpenClaw agent 名称
  tools?: string[] // 可用工具列表
}

export interface RuntimeResult {
  content: string // 最终回复内容
  turns?: number // 执行轮次
  stoppedReason?: string // 停止原因
  toolsUsed?: string[] // 使用的工具
  raw?: unknown // 原始输出（调试用）
}

export interface RuntimeAdapter {
  info: RuntimeInfo
  execute(
    messages: RuntimeMessage[],
    options: RuntimeOptions
  ): Promise<RuntimeResult>
  healthCheck(): Promise<boolean>
}

// ====================================================
// 1. 内置 LLM 运行时
// ====================================================
class BuiltinRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'built-in',
    label: '内置运行时',
    description: '基于 z-ai-web-dev-sdk 的内置 LLM 运行时，支持 GLM 系列模型，开箱即用',
    icon: 'Cpu',
    available: true,
    capabilities: ['chat', 'markdown', 'a2ui', 'multi-model'],
  }

  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const content = await chatCompletion(
      messages.map((m) => ({ role: m.role, content: m.content })),
      { model: options.model, temperature: options.temperature }
    )
    return {
      content,
      turns: 1,
      stoppedReason: 'completed',
    }
  }

  async healthCheck(): Promise<boolean> {
    return true
  }
}

// ====================================================
// 2. Hermes Agent CLI 运行时
// ====================================================
class HermesRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'hermes',
    label: 'Hermes Agent',
    description: 'NousResearch Hermes Agent 自改进运行时，内置技能学习循环、记忆、多平台消息',
    icon: 'Crown',
    available: false,
    installHint: 'curl -fsSL https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh | bash',
    capabilities: ['chat', 'skills', 'memory', 'tools', 'self-improving', 'mcp-client', 'multi-platform'],
  }

  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    // 构建 hermes CLI 调用
    const systemMsg = messages.find((m) => m.role === 'system')
    const userMsgs = messages.filter((m) => m.role !== 'system')
    const lastUser = userMsgs[userMsgs.length - 1]

    if (!lastUser) {
      return { content: '无用户消息', turns: 0, stoppedReason: 'no_input' }
    }

    // 构建 prompt（合并 system + 历史 + 最后用户消息）
    const promptParts: string[] = []
    if (systemMsg) promptParts.push(`[System]\n${systemMsg.content}`)
    const history = userMsgs.slice(0, -1)
    for (const m of history) {
      promptParts.push(`[${m.role === 'user' ? 'User' : 'Assistant'}]\n${m.content}`)
    }
    promptParts.push(`[User]\n${lastUser.content}`)
    const prompt = promptParts.join('\n\n')

    // 调用 hermes CLI
    const args = [
      'hermes',
      options.hermesProfile ? `--profile ${options.hermesProfile}` : '',
      '--no-tui',
      '--max-turns', String(options.maxTurns || 8),
      `"${prompt.replace(/"/g, '\\"')}"`,
    ].filter(Boolean)

    try {
      const { stdout } = await execAsync(args.join(' '), {
        timeout: 120000,
        env: { ...process.env },
      })
      return {
        content: stdout.trim(),
        turns: options.maxTurns || 8,
        stoppedReason: 'completed',
        toolsUsed: [],
      }
    } catch (e) {
      const err = e as Error & { stderr?: string }
      return {
        content: `Hermes 运行时调用失败：${err.message}\n${err.stderr || ''}\n\n请确保已安装 Hermes Agent：${this.info.installHint}`,
        turns: 0,
        stoppedReason: 'error',
      }
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      await execAsync('which hermes', { timeout: 5000 })
      this.info.available = true
      return true
    } catch {
      this.info.available = false
      return false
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
    capabilities: ['chat', 'memory', 'tools', 'taskflows', 'multi-model', 'plugins', 'channels'],
  }

  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const systemMsg = messages.find((m) => m.role === 'system')
    const userMsgs = messages.filter((m) => m.role !== 'system')
    const lastUser = userMsgs[userMsgs.length - 1]

    if (!lastUser) {
      return { content: '无用户消息', turns: 0, stoppedReason: 'no_input' }
    }

    const promptParts: string[] = []
    if (systemMsg) promptParts.push(`[System]\n${systemMsg.content}`)
    const history = userMsgs.slice(0, -1)
    for (const m of history) {
      promptParts.push(`[${m.role === 'user' ? 'User' : 'Assistant'}]\n${m.content}`)
    }
    promptParts.push(`[User]\n${lastUser.content}`)
    const prompt = promptParts.join('\n\n')

    const args = [
      'openclaw',
      options.openclawAgent ? `--agent ${options.openclawAgent}` : '',
      '--no-tui',
      '--max-turns', String(options.maxTurns || 8),
      `"${prompt.replace(/"/g, '\\"')}"`,
    ].filter(Boolean)

    try {
      const { stdout } = await execAsync(args.join(' '), {
        timeout: 120000,
        env: { ...process.env },
      })
      return {
        content: stdout.trim(),
        turns: options.maxTurns || 8,
        stoppedReason: 'completed',
        toolsUsed: [],
      }
    } catch (e) {
      const err = e as Error & { stderr?: string }
      return {
        content: `OpenClaw 运行时调用失败：${err.message}\n${err.stderr || ''}\n\n请确保已安装 OpenClaw：${this.info.installHint}`,
        turns: 0,
        stoppedReason: 'error',
      }
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      await execAsync('which openclaw', { timeout: 5000 })
      this.info.available = true
      return true
    } catch {
      this.info.available = false
      return false
    }
  }
}

// ====================================================
// 运行时注册表
// ====================================================
const runtimes: Map<RuntimeType, RuntimeAdapter> = new Map()

export function registerRuntime(adapter: RuntimeAdapter) {
  runtimes.set(adapter.info.id, adapter)
}

export function getRuntime(type: RuntimeType): RuntimeAdapter | undefined {
  return runtimes.get(type)
}

export function listRuntimes(): RuntimeInfo[] {
  return Array.from(runtimes.values()).map((r) => r.info)
}

export async function checkAllRuntimes(): Promise<RuntimeInfo[]> {
  const adapters = Array.from(runtimes.values())
  await Promise.all(adapters.map((a) => a.healthCheck().catch(() => false)))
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

// 注册默认运行时
registerRuntime(new BuiltinRuntime())
registerRuntime(new HermesRuntime())
registerRuntime(new OpenClawRuntime())
